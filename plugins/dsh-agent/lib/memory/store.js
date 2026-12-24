import { DatabaseSync } from 'node:sqlite'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  MANAGED_BY,
  SKILL_NAME_RE,
  appendSourceFooter,
  parseSkillFile,
  serializeSkillFile,
} from './skill-files.js'

const SCHEMA_VERSION = 2
const MAX_SUMMARY_LENGTH = 600
const MAX_NAME_LENGTH = 200
const MAX_DETAIL_CHARS = 100000
const DEFAULT_SKILL_RANK = 450
const PREFERENCE_KEY_RE = /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u
const PREFERENCE_STRENGTHS = new Set(['must', 'prefer'])
const PREFERENCE_SCOPES = new Set(['global', 'domain', 'project'])
const PREFERENCE_SOURCES = new Set(['user', 'agent', 'import'])
const PREFERENCE_TEXT_LIMITS = {
  title: 120,
  category: 40,
  content: 5000,
  rationale: 1000,
  scope_value: 120,
  evidence: 500,
}

const TEXT_LIMITS = {
  summary: MAX_SUMMARY_LENGTH,
  domain: 120,
  problem: 50000,
  process: 100000,
  solution: 50000,
  outcome: 20000,
  lessons: 50000,
  project_path: 500,
  session_id: 200,
}

const SINGLE_LINE_FIELDS = new Set(['name', 'summary', 'domain', 'project_path', 'session_id'])

const LIST_LIMITS = {
  pitfalls: { maxItems: 60, maxLength: 1000 },
  tech_stack: { maxItems: 100, maxLength: 120 },
  tags: { maxItems: 100, maxLength: 80 },
  files: { maxItems: 200, maxLength: 500 },
}

const STATUSES = new Set(['completed', 'active', 'paused'])

const SEARCH_FIELDS = [
  ['name', 8],
  ['tags', 6],
  ['tech_stack', 5],
  ['domain', 4],
  ['summary', 4],
  ['problem', 2],
  ['solution', 2],
  ['lessons', 2],
  ['pitfalls', 2],
  ['outcome', 1],
  ['process', 1],
  ['files', 1],
]

const STOPWORDS = new Set([
  '什么', '怎么', '如何', '哪些', '哪个', '哪里', '之前', '以前', '上次', '做过',
  '相关', '关于', '一个', '一下', '这个', '那个', '我的', '我们', '请问', '帮我',
  '查一下', '找一下', '回顾', '记忆库', '有没有', '是否', '可以', '怎么才', '做过哪些',
])

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  summary TEXT NOT NULL,
  domain TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'completed',
  problem TEXT NOT NULL DEFAULT '',
  process TEXT NOT NULL DEFAULT '',
  solution TEXT NOT NULL DEFAULT '',
  outcome TEXT NOT NULL DEFAULT '',
  lessons TEXT NOT NULL DEFAULT '',
  pitfalls TEXT NOT NULL DEFAULT '[]',
  tech_stack TEXT NOT NULL DEFAULT '[]',
  tags TEXT NOT NULL DEFAULT '[]',
  files TEXT NOT NULL DEFAULT '[]',
  project_path TEXT NOT NULL DEFAULT '',
  session_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_projects_updated ON projects(updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_projects_name ON projects(name COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS skills (
  name TEXT PRIMARY KEY,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  description TEXT NOT NULL,
  when_to_use TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  path TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_skills_project ON skills(project_id);
`

const PREFERENCES_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS preferences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '其他',
  content TEXT NOT NULL,
  rationale TEXT NOT NULL DEFAULT '',
  strength TEXT NOT NULL DEFAULT 'prefer' CHECK (strength IN ('must', 'prefer')),
  scope_type TEXT NOT NULL DEFAULT 'global' CHECK (scope_type IN ('global', 'domain', 'project')),
  scope_value TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'user' CHECK (source IN ('user', 'agent', 'import')),
  evidence TEXT NOT NULL DEFAULT '',
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (key, scope_type, scope_value)
);
CREATE INDEX IF NOT EXISTS idx_preferences_status ON preferences(enabled, strength, scope_type, category);
`

export class ProjectMemoryStore {
  /**
   * @param {{ dbPath: string, skillsDir: string, maxDetailChars?: number, defaultSearchLimit?: number }} options
   */
  constructor(options) {
    if (!options?.dbPath || !options?.skillsDir) {
      throw new Error('ProjectMemoryStore requires dbPath and skillsDir')
    }
    this.dbPath = path.resolve(options.dbPath)
    this.skillsDir = path.resolve(options.skillsDir)
    this.maxDetailChars = clampInteger(options.maxDetailChars ?? 20000, 1000, MAX_DETAIL_CHARS)
    this.defaultSearchLimit = clampInteger(options.defaultSearchLimit ?? 5, 1, 20)
    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true })
    fs.mkdirSync(this.skillsDir, { recursive: true })
    this.db = new DatabaseSync(this.dbPath)
    this.db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;')
    this.#migrate()
  }

  #migrate() {
    const row = this.db.prepare('PRAGMA user_version').get()
    const version = Number(row?.user_version ?? 0)
    if (version > SCHEMA_VERSION) {
      throw new Error(`project-memory database schema ${version} is newer than supported schema ${SCHEMA_VERSION}`)
    }
    if (version === 0) {
      this.db.exec('BEGIN IMMEDIATE')
      try {
        this.db.exec(SCHEMA_SQL)
        this.db.exec(PREFERENCES_SCHEMA_SQL)
        this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
        this.db.exec('COMMIT')
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
      return
    }
    if (version === 1) {
      this.db.exec('BEGIN IMMEDIATE')
      try {
        const current = Number(this.db.prepare('PRAGMA user_version').get()?.user_version ?? 0)
        if (current === 1) {
          this.db.exec(PREFERENCES_SCHEMA_SQL)
          this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
        }
        this.db.exec('COMMIT')
      } catch (error) {
        try {
          this.db.exec('ROLLBACK')
        } catch {
          // Preserve the original migration failure.
        }
        throw error
      }
    }
  }

  close() {
    if (!this.db) return
    const db = this.db
    this.db = null
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);')
    } catch {
      // A read-only or already-closed database does not need a checkpoint.
    }
    db.close()
  }

  #assertOpen() {
    if (!this.db) throw new Error('project-memory database is closed')
  }

  #checkpoint() {
    try {
      // Fold committed WAL frames into the main database so backups and file-size diagnostics see fresh data.
      this.db.exec('PRAGMA wal_checkpoint(PASSIVE);')
    } catch {
      // A checkpoint may be blocked by a concurrent reader; the committed data is still durable in WAL.
    }
  }

  #rowToProject(row) {
    return {
      id: Number(row.id),
      slug: row.slug,
      name: row.name,
      summary: row.summary,
      domain: row.domain,
      status: row.status,
      problem: row.problem,
      process: row.process,
      solution: row.solution,
      outcome: row.outcome,
      lessons: row.lessons,
      pitfalls: parseJsonArray(row.pitfalls),
      tech_stack: parseJsonArray(row.tech_stack),
      tags: parseJsonArray(row.tags),
      files: parseJsonArray(row.files),
      project_path: row.project_path,
      session_id: row.session_id,
      created_at: row.created_at,
      updated_at: row.updated_at,
      completed_at: row.completed_at ?? null,
    }
  }

  #skillRowsForProject(projectId) {
    return this.db.prepare(
      'SELECT name, description, when_to_use, version, path, updated_at FROM skills WHERE project_id = ? ORDER BY name',
    ).all(projectId).map((row) => ({
      name: row.name,
      description: row.description,
      when_to_use: row.when_to_use,
      version: Number(row.version),
      path: row.path,
      updated_at: row.updated_at,
    }))
  }

  #findProjectRow({ id, slug, name } = {}) {
    if (id !== undefined && id !== null) {
      return this.db.prepare('SELECT * FROM projects WHERE id = ?').get(Number(id)) ?? null
    }
    if (slug !== undefined && slug !== null) {
      return this.db.prepare('SELECT * FROM projects WHERE slug = ?').get(String(slug).trim()) ?? null
    }
    if (name !== undefined && name !== null) {
      return this.db.prepare('SELECT * FROM projects WHERE name = ? COLLATE NOCASE ORDER BY updated_at DESC LIMIT 1').get(String(name).trim()) ?? null
    }
    return null
  }

  /**
   * Search projects using CJK-friendly substring/bigram matching and weighted field scoring.
   * An empty query lists recently updated projects.
   */
  search(query = '', options = {}) {
    this.#assertOpen()
    const text = String(query ?? '').trim()
    const requestedLimit = options.limit ?? this.defaultSearchLimit
    const limit = clampInteger(requestedLimit, 1, 20)
    const projects = this.db.prepare('SELECT * FROM projects ORDER BY updated_at DESC, id DESC').all().map((row) => {
      const project = this.#rowToProject(row)
      project.skill_names = []
      return project
    })
    const skillRows = this.db.prepare('SELECT project_id, name FROM skills WHERE project_id IS NOT NULL ORDER BY name').all()
    const skillMap = new Map()
    for (const row of skillRows) {
      const key = Number(row.project_id)
      if (!skillMap.has(key)) skillMap.set(key, [])
      skillMap.get(key).push(row.name)
    }
    for (const project of projects) project.skill_names = skillMap.get(project.id) ?? []

    if (!text) {
      return { query: '', terms: [], results: projects.slice(0, limit) }
    }
    const terms = tokenizeQuery(text)
    if (terms.length === 0) {
      return { query: text, terms: [], results: [] }
    }
    const phrase = text.toLowerCase()
    const scored = []
    for (const project of projects) {
      const fields = {}
      for (const [field] of SEARCH_FIELDS) {
        const value = project[field]
        fields[field] = Array.isArray(value) ? value.join(' ').toLowerCase() : String(value ?? '').toLowerCase()
      }
      let score = 0
      let matched = 0
      for (const term of terms) {
        let hit = false
        for (const [field, weight] of SEARCH_FIELDS) {
          const count = countOccurrences(fields[field], term)
          if (count > 0) {
            score += weight * (1 + Math.min(count - 1, 3) * 0.25)
            hit = true
          }
        }
        if (hit) {
          matched += 1
          score += 2
        }
      }
      if (matched === 0) continue
      if (phrase.length >= 2) {
        if (fields.name.includes(phrase)) score += 12
        if (fields.tags.includes(phrase) || fields.tech_stack.includes(phrase)) score += 8
        if (fields.summary.includes(phrase)) score += 4
      }
      project.score = Math.round(score * 100) / 100
      scored.push(project)
    }
    scored.sort((a, b) => b.score - a.score || b.updated_at.localeCompare(a.updated_at) || b.id - a.id)
    return { query: text, terms, results: scored.slice(0, limit) }
  }

  /**
   * Read a full project record and its published skills.
   */
  get({ id, slug, name } = {}) {
    this.#assertOpen()
    const row = this.#findProjectRow({ id, slug, name })
    if (!row) return null
    const project = this.#rowToProject(row)
    project.skills = this.#skillRowsForProject(project.id)
    return project
  }

  #preferenceRow(row) {
    return {
      id: Number(row.id),
      key: row.key,
      title: row.title,
      category: row.category,
      content: row.content,
      rationale: row.rationale,
      strength: row.strength,
      scope_type: row.scope_type,
      scope_value: row.scope_value,
      source: row.source,
      evidence: row.evidence,
      enabled: Boolean(Number(row.enabled)),
      created_at: row.created_at,
      updated_at: row.updated_at,
    }
  }

  /**
   * Read one user preference by id.
   */
  getPreference(id) {
    this.#assertOpen()
    const numericId = Number(id)
    if (!Number.isInteger(numericId) || numericId <= 0) throw new Error('preference id must be a positive integer')
    const row = this.db.prepare('SELECT * FROM preferences WHERE id = ?').get(numericId)
    return row ? this.#preferenceRow(row) : null
  }

  /**
   * List user preferences. Disabled entries are included unless enabled is supplied.
   * When context is supplied, scoped entries are annotated with `applicable` for that context.
   */
  listPreferences(options = {}) {
    this.#assertOpen()
    const query = String(options.query ?? '').trim().toLowerCase()
    const category = String(options.category ?? '').trim().toLowerCase()
    const scopeType = String(options.scope_type ?? '').trim()
    const strength = String(options.strength ?? '').trim()
    const context = String(options.context ?? '').trim()
    const rows = this.db.prepare(`
      SELECT * FROM preferences
      ORDER BY enabled DESC,
        CASE strength WHEN 'must' THEN 0 ELSE 1 END,
        CASE scope_type WHEN 'project' THEN 0 WHEN 'domain' THEN 1 ELSE 2 END,
        category COLLATE NOCASE, key COLLATE NOCASE, id
    `).all()
    let preferences = rows.map((row) => this.#preferenceRow(row))
    if (options.enabled !== undefined && options.enabled !== null) {
      preferences = preferences.filter((item) => item.enabled === Boolean(options.enabled))
    }
    if (category) preferences = preferences.filter((item) => item.category.toLowerCase() === category)
    if (scopeType) preferences = preferences.filter((item) => item.scope_type === scopeType)
    if (strength) preferences = preferences.filter((item) => item.strength === strength)
    if (query) {
      const fields = ['key', 'title', 'category', 'content', 'rationale', 'scope_value', 'evidence', 'source']
      preferences = preferences.filter((item) => fields.some((field) => String(item[field] ?? '').toLowerCase().includes(query)))
    }
    const normalizedContext = normalizePreferenceContext(context)
    preferences = preferences.map((item) => ({
      ...item,
      applicable: item.scope_type === 'global' ? true : normalizedContext ? preferenceScopeMatches(item.scope_value, normalizedContext) : null,
    }))
    return { total: preferences.length, context, preferences }
  }

  /**
   * Create or update a user preference. Updates only change supplied fields.
   * A duplicate (key, scope_type, scope_value) is rejected on create; pass id to update.
   */
  savePreference(input = {}) {
    this.#assertOpen()
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('preference input must be an object')
    const now = new Date().toISOString()
    const values = {}
    if (input.key !== undefined) values.key = normalizePreferenceKey(input.key)
    if (input.title !== undefined) values.title = normalizeSingleLine(input.title, 'title', PREFERENCE_TEXT_LIMITS.title)
    if (input.category !== undefined) {
      values.category = normalizeSingleLine(input.category, 'category', PREFERENCE_TEXT_LIMITS.category) || '其他'
    }
    if (input.content !== undefined) values.content = normalizeMultiline(input.content, 'content', PREFERENCE_TEXT_LIMITS.content)
    if (input.rationale !== undefined) values.rationale = normalizeMultiline(input.rationale, 'rationale', PREFERENCE_TEXT_LIMITS.rationale)
    if (input.scope_value !== undefined) values.scope_value = normalizeSingleLine(input.scope_value, 'scope_value', PREFERENCE_TEXT_LIMITS.scope_value)
    if (input.evidence !== undefined) values.evidence = normalizeSingleLine(input.evidence, 'evidence', PREFERENCE_TEXT_LIMITS.evidence)
    if (input.strength !== undefined) {
      if (!PREFERENCE_STRENGTHS.has(input.strength)) throw new Error('strength must be one of: must, prefer')
      values.strength = input.strength
    }
    if (input.scope_type !== undefined) {
      if (!PREFERENCE_SCOPES.has(input.scope_type)) throw new Error('scope_type must be one of: global, domain, project')
      values.scope_type = input.scope_type
    }
    if (input.source !== undefined) {
      if (!PREFERENCE_SOURCES.has(input.source)) throw new Error('source must be one of: user, agent, import')
      values.source = input.source
    }
    if (input.enabled !== undefined) {
      if (typeof input.enabled !== 'boolean') throw new Error('enabled must be a boolean')
      values.enabled = input.enabled ? 1 : 0
    }
    if (values.title !== undefined && !values.title) throw new Error('preference title must not be empty')
    if (values.content !== undefined && !values.content) throw new Error('preference content must not be empty')

    let existing = null
    if (input.id !== undefined && input.id !== null) {
      if (!Number.isInteger(input.id) || input.id <= 0) throw new Error('preference id must be a positive integer')
      existing = this.db.prepare('SELECT * FROM preferences WHERE id = ?').get(input.id)
      if (!existing) throw new Error(`preference #${input.id} was not found`)
    }

    if (!existing) {
      if (!values.key) throw new Error('key is required to create a preference')
      if (!values.title) throw new Error('title is required to create a preference')
      if (!values.content) throw new Error('content is required to create a preference')
      const scopeType = values.scope_type ?? 'global'
      if (scopeType === 'global' && values.scope_value) {
        throw new Error('scope_value must be omitted or empty for global preferences')
      }
      const scopeValue = scopeType === 'global' ? '' : (values.scope_value ?? '')
      if (scopeType !== 'global' && !scopeValue) {
        throw new Error(`scope_value is required for ${scopeType} preferences`)
      }
      const duplicate = this.db.prepare(
        'SELECT id, title FROM preferences WHERE key = ? AND scope_type = ? AND scope_value = ?',
      ).get(values.key, scopeType, scopeValue)
      if (duplicate) {
        throw new Error(`preference "${values.key}" already exists for scope ${scopeType}${scopeValue ? `:${scopeValue}` : ''} (#${duplicate.id} ${duplicate.title}); pass id to update it instead`)
      }
      const info = this.db.prepare(`
        INSERT INTO preferences (
          key, title, category, content, rationale, strength, scope_type, scope_value,
          source, evidence, enabled, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        values.key,
        values.title,
        values.category ?? '其他',
        values.content,
        values.rationale ?? '',
        values.strength ?? 'prefer',
        scopeType,
        scopeValue,
        values.source ?? 'user',
        values.evidence ?? '',
        values.enabled ?? 1,
        now,
        now,
      )
      const id = Number(info.lastInsertRowid)
      this.#checkpoint()
      return { created: true, preference: this.getPreference(id) }
    }

    const finalKey = values.key ?? existing.key
    const finalScopeType = values.scope_type ?? existing.scope_type
    let finalScopeValue
    if (finalScopeType === 'global') {
      if (values.scope_value) throw new Error('scope_value must be omitted or empty for global preferences')
      finalScopeValue = ''
    } else {
      finalScopeValue = values.scope_value !== undefined
        ? values.scope_value
        : (existing.scope_type === 'global' ? '' : existing.scope_value)
      if (!finalScopeValue) throw new Error(`scope_value is required for ${finalScopeType} preferences`)
    }
    const duplicate = this.db.prepare(
      'SELECT id, title FROM preferences WHERE key = ? AND scope_type = ? AND scope_value = ? AND id <> ?',
    ).get(finalKey, finalScopeType, finalScopeValue, Number(existing.id))
    if (duplicate) {
      throw new Error(`another preference already uses "${finalKey}" for scope ${finalScopeType}${finalScopeValue ? `:${finalScopeValue}` : ''} (#${duplicate.id} ${duplicate.title})`)
    }
    const sets = []
    const params = []
    for (const field of ['key', 'title', 'category', 'content', 'rationale', 'strength', 'source', 'evidence', 'enabled']) {
      if (values[field] !== undefined) {
        sets.push(`${field} = ?`)
        params.push(values[field])
      }
    }
    if (values.scope_type !== undefined || values.scope_value !== undefined) {
      sets.push('scope_type = ?', 'scope_value = ?')
      params.push(finalScopeType, finalScopeValue)
    }
    sets.push('updated_at = ?')
    params.push(now, Number(existing.id))
    this.db.prepare(`UPDATE preferences SET ${sets.join(', ')} WHERE id = ?`).run(...params)
    this.#checkpoint()
    return { created: false, preference: this.getPreference(Number(existing.id)) }
  }

  /**
   * Permanently delete a user preference by id.
   */
  deletePreference(id) {
    this.#assertOpen()
    const numericId = Number(id)
    if (!Number.isInteger(numericId) || numericId <= 0) throw new Error('preference id must be a positive integer')
    const existing = this.db.prepare('SELECT * FROM preferences WHERE id = ?').get(numericId)
    if (!existing) throw new Error(`preference #${numericId} was not found`)
    const preference = this.#preferenceRow(existing)
    this.db.prepare('DELETE FROM preferences WHERE id = ?').run(numericId)
    this.#checkpoint()
    return { deleted: numericId, preference }
  }

  /**
   * Create or update a project memory. Updates only change supplied fields.
   */
  save(input = {}) {
    this.#assertOpen()
    const now = new Date().toISOString()
    let existing = null
    if (input.id !== undefined && input.id !== null) {
      existing = this.#findProjectRow({ id: input.id })
      if (!existing) throw new Error(`project memory #${input.id} was not found`)
    } else if (input.slug !== undefined && input.slug !== null && String(input.slug).trim() !== '') {
      const slug = validateSlug(input.slug)
      existing = this.#findProjectRow({ slug })
    } else if (input.name !== undefined && input.name !== null && String(input.name).trim() !== '') {
      existing = this.#findProjectRow({ name: normalizeSingleLine(input.name, 'name', MAX_NAME_LENGTH) })
    }
    if (input.slug !== undefined && input.slug !== null && String(input.slug).trim() !== '') {
      const suppliedSlug = validateSlug(input.slug)
      if (existing && existing.slug !== suppliedSlug) {
        throw new Error(`slug of project memory #${existing.id} is "${existing.slug}" and cannot be changed to "${suppliedSlug}"`)
      }
    }

    const values = {}
    if (input.name !== undefined) values.name = normalizeSingleLine(input.name, 'name', MAX_NAME_LENGTH)
    if (input.summary !== undefined) values.summary = normalizeSingleLine(input.summary, 'summary', MAX_SUMMARY_LENGTH)
    for (const field of ['domain', 'project_path', 'session_id']) {
      if (input[field] !== undefined) values[field] = normalizeSingleLine(input[field], field, TEXT_LIMITS[field])
    }
    for (const field of ['problem', 'process', 'solution', 'outcome', 'lessons']) {
      if (input[field] !== undefined) values[field] = normalizeMultiline(input[field], field, TEXT_LIMITS[field])
    }
    for (const field of Object.keys(LIST_LIMITS)) {
      if (input[field] !== undefined) values[field] = normalizeList(input[field], field, LIST_LIMITS[field])
    }
    if (input.status !== undefined) {
      if (!STATUSES.has(input.status)) throw new Error('status must be one of: completed, active, paused')
      values.status = input.status
    }
    if (!existing) {
      if (!values.name) throw new Error('name is required to create a project memory')
      if (!values.summary) throw new Error('summary is required to create a project memory (one or two sentences)')
    }
    const finalStatus = values.status ?? existing?.status ?? 'completed'
    const completingNow = existing
      ? values.status === 'completed' && existing.status !== 'completed'
      : finalStatus === 'completed'
    if (completingNow) {
      const previous = existing ? this.#rowToProject(existing) : {}
      validateCompletedQuality({
        domain: values.domain ?? previous.domain ?? '',
        tags: values.tags ?? previous.tags ?? [],
        process: values.process ?? previous.process ?? '',
        solution: values.solution ?? previous.solution ?? '',
        outcome: values.outcome ?? previous.outcome ?? '',
        lessons: values.lessons ?? previous.lessons ?? '',
      })
    }
    if (!existing) {
      if (values.status === undefined) values.status = 'completed'
      const baseSlug = input.slug !== undefined && input.slug !== null && String(input.slug).trim() !== ''
        ? validateSlug(input.slug)
        : slugify(values.name)
      const slug = this.#uniqueSlug(baseSlug, null)
      const status = values.status
      const completedAt = status === 'completed' ? now : null
      const info = this.db.prepare(`
        INSERT INTO projects (
          slug, name, summary, domain, status, problem, process, solution, outcome, lessons,
          pitfalls, tech_stack, tags, files, project_path, session_id, created_at, updated_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        slug,
        values.name,
        values.summary,
        values.domain ?? '',
        status,
        values.problem ?? '',
        values.process ?? '',
        values.solution ?? '',
        values.outcome ?? '',
        values.lessons ?? '',
        JSON.stringify(values.pitfalls ?? []),
        JSON.stringify(values.tech_stack ?? []),
        JSON.stringify(values.tags ?? []),
        JSON.stringify(values.files ?? []),
        values.project_path ?? '',
        values.session_id ?? '',
        now,
        now,
        completedAt,
      )
      const id = Number(info.lastInsertRowid)
      this.#checkpoint()
      return { created: true, project: this.get({ id }) }
    }

    const sets = []
    const params = []
    const columns = {
      name: 'name',
      summary: 'summary',
      domain: 'domain',
      status: 'status',
      problem: 'problem',
      process: 'process',
      solution: 'solution',
      outcome: 'outcome',
      lessons: 'lessons',
      project_path: 'project_path',
      session_id: 'session_id',
    }
    for (const [field, column] of Object.entries(columns)) {
      if (values[field] !== undefined) {
        sets.push(`${column} = ?`)
        params.push(values[field])
      }
    }
    for (const field of Object.keys(LIST_LIMITS)) {
      if (values[field] !== undefined) {
        sets.push(`${field} = ?`)
        params.push(JSON.stringify(values[field]))
      }
    }
    if (values.status === 'completed' && !existing.completed_at) {
      sets.push('completed_at = ?')
      params.push(now)
    }
    sets.push('updated_at = ?')
    params.push(now)
    params.push(Number(existing.id))
    this.db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).run(...params)
    this.#checkpoint()
    return { created: false, project: this.get({ id: Number(existing.id) }) }
  }

  #uniqueSlug(base, excludeId) {
    let candidate = base
    let suffix = 2
    for (;;) {
      const row = this.db.prepare('SELECT id FROM projects WHERE slug = ?').get(candidate)
      if (!row || (excludeId !== null && Number(row.id) === Number(excludeId))) return candidate
      const tail = `-${suffix}`
      candidate = `${base.slice(0, Math.max(1, 80 - tail.length))}${tail}`
      suffix += 1
    }
  }

  /**
   * Render a project memory as readable Markdown, optionally truncating the output.
   */
  formatProjectMarkdown(project, options = {}) {
    const maxChars = options.maxChars ?? Infinity
    const parts = [`# #${project.id} ${project.name}`, '']
    const meta = [`状态：${project.status}`, ...(project.domain ? [`领域：${project.domain}`] : []), `更新：${project.updated_at}`]
    parts.push(`> ${meta.join(' · ')}`, '', '## 摘要', '', project.summary)
    if (project.tech_stack?.length) {
      parts.push('', '## 技术栈', '', project.tech_stack.map((item) => `\`${item}\``).join('、'))
    }
    if (project.tags?.length) {
      parts.push('', '## 标签', '', project.tags.map((item) => `\`${item}\``).join('、'))
    }
    if (project.problem) parts.push('', '## 问题与约束', '', project.problem)
    if (project.process) parts.push('', '## 过程与架构', '', project.process)
    if (project.solution && project.solution !== project.process) parts.push('', '## 关键设计与解决方案', '', project.solution)
    if (project.outcome) parts.push('', '## 结果', '', project.outcome)
    if (project.pitfalls?.length) parts.push('', '## 踩坑', '', ...project.pitfalls.map((item) => `- ${item}`))
    if (project.lessons) parts.push('', '## 可复用经验', '', project.lessons)
    if (project.files?.length) parts.push('', '## 关键文件', '', ...project.files.map((item) => `- \`${item}\``))
    if (project.skills?.length) {
      parts.push('', '## 已发布 Skill', '', ...project.skills.map((skill) =>
        `- \`${skill.name}\` v${skill.version} — ${skill.description}（可用 \`skill\` 工具加载）`))
    }
    const metadata = [
      `- slug：\`${project.slug}\``,
      ...(project.project_path ? [`- 项目路径：\`${project.project_path}\``] : []),
      ...(project.session_id ? [`- Session：\`${project.session_id}\``] : []),
      `- 创建：${project.created_at}`,
      ...(project.completed_at ? [`- 完成：${project.completed_at}`] : []),
    ]
    parts.push('', '## 元数据', '', ...metadata)
    let markdown = parts.join('\n')
    let truncated = false
    if (Number.isFinite(maxChars) && markdown.length > maxChars) {
      truncated = true
      markdown = `${markdown.slice(0, maxChars)}\n\n> [内容已截断：显示 ${maxChars} / ${markdown.length} 字符。可增大 max_chars，或直接查询 SQLite 数据库。]`
    }
    return { markdown, truncated }
  }

  /**
   * Publish or update a curated skill bundle linked to a project memory.
   * Raw project dumps are rejected: instructions, routing metadata, and an explicit reuse assertion are required.
   */
  publishSkill(input = {}) {
    this.#assertOpen()
    let projectRow = null
    if (input.project_id !== undefined && input.project_id !== null) {
      projectRow = this.#findProjectRow({ id: input.project_id })
      if (!projectRow) throw new Error(`project memory #${input.project_id} was not found`)
    } else if (input.project_slug !== undefined && input.project_slug !== null && String(input.project_slug).trim() !== '') {
      projectRow = this.#findProjectRow({ slug: String(input.project_slug).trim() })
      if (!projectRow) throw new Error(`project memory with slug "${input.project_slug}" was not found`)
    } else {
      throw new Error('project_id or project_slug is required to publish a skill')
    }
    const projectId = Number(projectRow.id)
    const project = this.get({ id: projectId })

    const name = String(input.name ?? '').trim()
    if (!SKILL_NAME_RE.test(name) || name.length < 2 || name.length > 64) {
      throw new Error('skill name must be 2–64 characters of kebab-case: lowercase letters, digits, and single hyphens')
    }
    if (input.description === undefined || input.description === null) {
      throw new Error('description is required: state the reusable method and its scope')
    }
    let description = normalizeSingleLine(input.description, 'description', 500)
    if (!description) throw new Error('skill description must not be empty')
    if (input.when_to_use === undefined || input.when_to_use === null) {
      throw new Error('when_to_use is required: state the task conditions for loading this skill')
    }
    let whenToUse = normalizeSingleLine(input.when_to_use, 'when_to_use', 1000)
    if (!whenToUse) throw new Error('when_to_use must not be empty')
    if (input.reuse_check !== true) {
      throw new Error('reuse_check=true is required: publish only a transferable, sanitized method, never a project dump')
    }
    if (input.instructions === undefined || input.instructions === null) {
      throw new Error('instructions are required: supply curated reusable guidance; project details belong in memory or reference.md')
    }
    const raw = normalizeMultiline(input.instructions, 'instructions', 100000)
    if (!raw) throw new Error('instructions must not be empty')
    if (raw.length < 80) {
      throw new Error('instructions must contain at least 80 characters of curated, reusable guidance')
    }
    const content = appendSourceFooter(raw, project)

    const overwrite = input.overwrite === true
    const dir = path.join(this.skillsDir, name)
    const skillFile = path.join(dir, 'SKILL.md')
    const referenceFile = path.join(dir, 'reference.md')
    if (path.dirname(dir) !== this.skillsDir) throw new Error('invalid skill directory')
    const now = new Date().toISOString()
    const fileExists = fs.existsSync(skillFile)
    if (fileExists) {
      let managed = false
      try {
        const parsed = parseSkillFile(fs.readFileSync(skillFile, 'utf8'))
        managed = parsed?.metadata?.managed_by === MANAGED_BY
      } catch {
        managed = false
      }
      if (!managed) {
        throw new Error(`refusing to overwrite unmanaged skill "${name}" at ${skillFile}`)
      }
    }

    this.db.exec('BEGIN IMMEDIATE')
    try {
      const existing = this.db.prepare('SELECT * FROM skills WHERE name = ?').get(name) ?? null
      if (existing && Number(existing.project_id) !== projectId && !overwrite) {
        throw new Error(`skill "${name}" is already published from project #${existing.project_id}; pass overwrite=true to reassign it`)
      }
      if (fileExists && !existing && !overwrite) {
        throw new Error(`skill bundle "${name}" already exists on disk; pass overwrite=true to replace it`)
      }
      const version = existing ? Number(existing.version) + 1 : 1
      const skillText = serializeSkillFile({
        name,
        description,
        whenToUse: whenToUse || undefined,
        projectId,
        content,
      })
      const referenceText = this.formatProjectMarkdown(project).markdown
      fs.mkdirSync(dir, { recursive: true })
      atomicWrite(skillFile, skillText)
      atomicWrite(referenceFile, `${referenceText}\n`)
      this.db.prepare(`
        INSERT INTO skills (name, project_id, description, when_to_use, content, path, version, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(name) DO UPDATE SET
          project_id = excluded.project_id,
          description = excluded.description,
          when_to_use = excluded.when_to_use,
          content = excluded.content,
          path = excluded.path,
          version = excluded.version,
          updated_at = excluded.updated_at
      `).run(name, projectId, description, whenToUse, content, skillFile, version, now, now)
      this.db.exec('COMMIT')
      this.#checkpoint()
      return {
        name,
        project_id: projectId,
        description,
        when_to_use: whenToUse,
        version,
        path: skillFile,
        reference_path: referenceFile,
        directory: dir,
        created: !existing,
        updated: Boolean(existing),
      }
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // Preserve the original failure.
      }
      throw error
    }
  }

  /**
   * Read one curated project-memory Skill for selective, model-requested loading.
   * Memory Skills are deliberately not model-invocable through DSH's default
   * catalog; the memory tools load them on demand only after a memory hit.
   * @param {string} name
   */
  getPublishedSkill(name) {
    this.#assertOpen()
    const clean = String(name ?? '').trim()
    if (!SKILL_NAME_RE.test(clean)) return null
    const row = this.db.prepare('SELECT * FROM skills WHERE name = ?').get(clean)
    if (!row) return null
    const skillPath = row.path || path.join(this.skillsDir, clean, 'SKILL.md')
    const directory = path.dirname(skillPath)
    let parsed = null
    try {
      parsed = parseSkillFile(fs.readFileSync(skillPath, 'utf8'))
    } catch {
      parsed = null
    }
    return {
      name: row.name,
      description: parsed?.description || row.description || '',
      when_to_use: parsed?.whenToUse || row.when_to_use || '',
      content: parsed?.body || row.content || '',
      path: skillPath,
      reference_path: path.join(directory, 'reference.md'),
      directory,
      version: Number(row.version) || 1,
      updated_at: row.updated_at || null,
    }
  }

  stats() {
    this.#assertOpen()
    this.#checkpoint()
    const projects = Number(this.db.prepare('SELECT COUNT(*) AS count FROM projects').get()?.count ?? 0)
    const skillCount = Number(this.db.prepare('SELECT COUNT(*) AS count FROM skills').get()?.count ?? 0)
    const recent = this.search('', { limit: this.defaultSearchLimit }).results
    const skills = this.db.prepare('SELECT name, project_id, version, updated_at FROM skills ORDER BY name').all().map((row) => ({
      name: row.name,
      project_id: row.project_id === null ? null : Number(row.project_id),
      version: Number(row.version),
      updated_at: row.updated_at,
    }))
    let databaseBytes = 0
    try {
      databaseBytes = fs.statSync(this.dbPath).size
    } catch {
      databaseBytes = 0
    }
    const preferenceRows = this.db.prepare('SELECT * FROM preferences ORDER BY id').all().map((row) => this.#preferenceRow(row))
    const enabledPreferences = preferenceRows.filter((item) => item.enabled)
    const categoryCounts = new Map()
    for (const item of preferenceRows) categoryCounts.set(item.category, (categoryCounts.get(item.category) ?? 0) + 1)
    const preferenceSummary = {
      total: preferenceRows.length,
      enabled: enabledPreferences.length,
      disabled: preferenceRows.length - enabledPreferences.length,
      must: enabledPreferences.filter((item) => item.strength === 'must').length,
      prefer: enabledPreferences.filter((item) => item.strength === 'prefer').length,
      categories: [...categoryCounts.entries()]
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category)),
    }
    return {
      db_path: this.dbPath,
      skills_dir: this.skillsDir,
      schema_version: SCHEMA_VERSION,
      database_bytes: databaseBytes,
      counts: { projects, skills: skillCount, preferences: preferenceRows.length },
      preference_summary: preferenceSummary,
      latest_projects: recent.map(compactProject),
      skills,
    }
  }
}

/**
 * Create a DSH skill provider factory for `ctx.skills.registerProvider()`.
 * @param {{ skillsDir: string, providerName?: string, rank?: number }} options
 */
export function createMemorySkillProvider({ skillsDir, providerName = 'project-memory', rank = DEFAULT_SKILL_RANK }) {
  const root = path.resolve(skillsDir)
  return () => ({
    name: providerName,
    async list(options = {}) {
      options.signal?.throwIfAborted?.()
      let entries
      try {
        entries = await fs.promises.readdir(root, { withFileTypes: true })
      } catch (error) {
        if (error?.code === 'ENOENT') return []
        throw error
      }
      const candidates = []
      for (const entry of entries) {
        if (!entry.isDirectory()) continue
        options.signal?.throwIfAborted?.()
        const dir = path.join(root, entry.name)
        const file = path.join(dir, 'SKILL.md')
        let text
        try {
          text = await fs.promises.readFile(file, 'utf8')
        } catch (error) {
          if (error?.code === 'ENOENT') continue
          throw error
        }
        const parsed = parseSkillFile(text)
        if (!parsed || !SKILL_NAME_RE.test(parsed.name) || !parsed.description) continue
        candidates.push(candidateFromParsed(parsed, { dir, file, providerName, rank }))
      }
      candidates.sort((a, b) => a.name.localeCompare(b.name))
      return candidates
    },
    async get(candidate, options = {}) {
      options.signal?.throwIfAborted?.()
      if (!candidate || typeof candidate.name !== 'string') return undefined
      const dir = typeof candidate.locator?.dir === 'string' ? candidate.locator.dir : path.join(root, candidate.name)
      const file = path.join(dir, 'SKILL.md')
      let text
      try {
        text = await fs.promises.readFile(file, 'utf8')
      } catch (error) {
        if (error?.code === 'ENOENT') return undefined
        throw error
      }
      const parsed = parseSkillFile(text)
      if (!parsed || parsed.name !== candidate.name) return undefined
      const summary = candidateFromParsed(parsed, { dir, file, providerName, rank })
      return {
        ...summary,
        content: parsed.body,
      }
    },
  })
}

function candidateFromParsed(parsed, { dir, file, providerName, rank }) {
  return {
    name: parsed.name,
    description: parsed.description,
    ...(parsed.whenToUse ? { whenToUse: parsed.whenToUse } : {}),
    // Memory-published Skills stay out of DSH's model-facing skill catalog.
    // The model loads them selectively with memory_load_skill after memory_search/memory_get.
    invocation: { modelInvocable: false, userInvocable: true },
    source: 'custom',
    provider: providerName,
    rank,
    locator: { dir },
    resourceBase: { kind: 'directory', path: dir },
    path: file,
    ...(parsed.metadata ? { metadata: parsed.metadata } : {}),
  }
}

/**
 * Compact project representation used in tool results.
 */
export function compactProject(project) {
  return {
    id: project.id,
    slug: project.slug,
    name: project.name,
    summary: project.summary,
    domain: project.domain,
    status: project.status,
    tech_stack: project.tech_stack,
    tags: project.tags,
    skill_names: project.skill_names ?? (project.skills ?? []).map((skill) => skill.name),
    updated_at: project.updated_at,
    ...(project.score !== undefined ? { score: project.score } : {}),
  }
}

function parseJsonArray(text) {
  try {
    const parsed = JSON.parse(text)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function normalizeSingleLine(value, field, maxLength) {
  if (typeof value !== 'string') throw new Error(`${field} must be a string`)
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length > maxLength) throw new Error(`${field} must be at most ${maxLength} characters (got ${text.length})`)
  return text
}

function normalizeMultiline(value, field, maxLength) {
  if (typeof value !== 'string') throw new Error(`${field} must be a string`)
  const text = value.replace(/\r\n/g, '\n').trim()
  if (text.length > maxLength) throw new Error(`${field} must be at most ${maxLength} characters (got ${text.length})`)
  return text
}

function normalizeList(value, field, { maxItems, maxLength }) {
  let items
  if (Array.isArray(value)) items = value
  else if (typeof value === 'string') items = value.split(/\r?\n|[,，;；]+/)
  else throw new Error(`${field} must be an array of strings`)
  const result = []
  for (const raw of items) {
    if (typeof raw !== 'string') throw new Error(`${field} must contain only strings`)
    const item = raw.replace(/\s+/g, ' ').trim()
    if (!item) continue
    if (item.length > maxLength) throw new Error(`${field} items must be at most ${maxLength} characters`)
    if (!result.includes(item)) result.push(item)
    if (result.length > maxItems) throw new Error(`${field} may contain at most ${maxItems} items`)
  }
  return result
}

function normalizePreferenceKey(value) {
  if (typeof value !== 'string') throw new Error('key must be a string')
  const key = value.trim().toLowerCase()
  if (!key) throw new Error('key must not be empty')
  if (key.length > 64) throw new Error('key must be at most 64 characters')
  if (!PREFERENCE_KEY_RE.test(key)) {
    throw new Error('key must start with a letter, number, or underscore and contain only letters, numbers, underscores, dots, or hyphens (no spaces)')
  }
  return key
}

function normalizePreferenceContext(context) {
  return String(context ?? '').toLowerCase().replace(/\s+/g, '')
}

function preferenceScopeMatches(scopeValue, normalizedContext) {
  const normalizedValue = normalizePreferenceContext(scopeValue)
  if (!normalizedValue || !normalizedContext) return false
  return normalizedContext.includes(normalizedValue) || normalizedValue.includes(normalizedContext)
}

function validateSlug(value) {
  if (typeof value !== 'string') throw new Error('slug must be a string')
  const slug = value.trim().toLowerCase()
  if (!SKILL_NAME_RE.test(slug) || slug.length > 80) {
    throw new Error('slug must be 1–80 characters of kebab-case (lowercase letters, digits, single hyphens)')
  }
  return slug
}

function validateCompletedQuality({ domain, tags, process, solution, outcome, lessons }) {
  if (!domain && (!Array.isArray(tags) || tags.length === 0)) {
    throw new Error('completed project memory needs classification: provide a non-empty domain or at least one tag')
  }
  if (!process && !solution) {
    throw new Error('completed project memory needs a reusable method: provide process or solution')
  }
  if (!outcome && !lessons) {
    throw new Error('completed project memory needs evidence or learning: provide outcome or lessons')
  }
}

function slugify(name) {
  let slug = String(name).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '')
  if (!slug) {
    slug = `project-${crypto.createHash('sha1').update(String(name)).digest('hex').slice(0, 8)}`
  }
  return slug
}

function tokenizeQuery(query) {
  const normalized = query.toLowerCase()
  const groups = normalized.match(/[a-z0-9][a-z0-9_.+#-]*|[\u3400-\u9fff]+/g) ?? []
  const terms = []
  const seen = new Set()
  const add = (term) => {
    if (!term || seen.has(term)) return
    seen.add(term)
    terms.push(term)
  }
  for (const group of groups) {
    if (/^[\u3400-\u9fff]+$/.test(group)) {
      if (group.length <= 4) add(group)
      for (let index = 0; index < group.length - 1; index += 1) {
        const bigram = group.slice(index, index + 2)
        if (!STOPWORDS.has(bigram)) add(bigram)
      }
      if (group.length === 1) add(group)
    } else {
      if (group.length >= 2) add(group)
      for (const part of group.split(/[._+#-]+/)) {
        if (part.length >= 2) add(part)
      }
    }
  }
  const filtered = terms.filter((term) => !STOPWORDS.has(term))
  return (filtered.length > 0 ? filtered : terms).slice(0, 40)
}

function countOccurrences(haystack, needle) {
  if (!haystack || !needle) return 0
  let count = 0
  let position = 0
  for (;;) {
    const found = haystack.indexOf(needle, position)
    if (found === -1) return count
    count += 1
    position = found + needle.length
  }
}

function clampInteger(value, min, max) {
  const number = Number(value)
  if (!Number.isFinite(number)) return min
  return Math.min(max, Math.max(min, Math.trunc(number)))
}

function atomicWrite(file, text) {
  const temp = `${file}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`
  try {
    fs.writeFileSync(temp, text, 'utf8')
    fs.renameSync(temp, file)
  } catch (error) {
    try {
      fs.rmSync(temp, { force: true })
    } catch {
      // Preserve the original write failure.
    }
    throw error
  }
}
