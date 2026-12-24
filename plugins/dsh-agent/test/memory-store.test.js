import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ProjectMemoryStore, createMemorySkillProvider } from '../lib/memory/store.js'
import { parseSkillFile } from '../lib/memory/skill-files.js'

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-project-memory-'))
  const state = {
    store: new ProjectMemoryStore({
      dbPath: path.join(dir, 'memory.sqlite3'),
      skillsDir: path.join(dir, 'skills'),
      defaultSearchLimit: 5,
    }),
  }
  t.after(() => {
    try {
      state.store.close()
    } catch {
      // Already closed by the test.
    }
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return {
    dir,
    get store() {
      return state.store
    },
    reopen() {
      state.store.close()
      state.store = new ProjectMemoryStore({
        dbPath: path.join(dir, 'memory.sqlite3'),
        skillsDir: path.join(dir, 'skills'),
      })
      return state.store
    },
  }
}

function completeProject(overrides = {}) {
  return {
    name: 'Alpha Project',
    summary: 'A complete project summary with verified outcome.',
    domain: 'tools',
    tech_stack: ['Node.js'],
    process: 'Initial process.',
    outcome: 'Verified outcome.',
    ...overrides,
  }
}

function curatedSkill(overrides = {}) {
  return {
    description: 'A reusable method for testing curated skill publication.',
    when_to_use: 'When testing curated skill publication in a fresh environment.',
    instructions: '# Curated method\n\n1. Confirm the environment and inputs.\n2. Apply the transferable method step by step.\n3. Verify the output with the acceptance checks before reporting completion.',
    reuse_check: true,
    ...overrides,
  }
}

test('initializes the SQLite schema and keeps data after reopening', (t) => {
  const f = fixture(t)
  const { dir, reopen } = f
  let store = f.store
  assert.equal(fs.existsSync(path.join(dir, 'memory.sqlite3')), true)
  let stats = store.stats()
  assert.equal(stats.schema_version, 2)
  assert.deepEqual(stats.counts, { projects: 0, skills: 0, preferences: 0 })

  const { created, project } = store.save(completeProject({
    name: 'DSH 项目记忆插件',
    slug: 'dsh-project-memory',
    summary: '用 SQLite 给 DSH 增加跨会话项目记忆，并把可复用经验发布成动态 skill。',
    domain: 'DSH 插件',
    tech_stack: ['DSH 0.3', 'SQLite', 'Node.js'],
    tags: ['memory', 'plugin'],
    problem: '每次新会话都从零开始，无法复用之前的项目经验。',
    process: '1. 建立 projects 与 skills 两张表。\n2. 用工具封装检索、读取、保存与发布。',
    solution: '显式记忆工具、系统提示规则、原生 skill provider 三者配合。',
    outcome: '单元测试与真实 DSH 工具调用均完成。',
    pitfalls: ['FTS5 默认分词对中文不友好，改用应用层关键词与二元组打分。'],
    lessons: '让模型显式搜索并写回经验，比自动保存更可控。',
    files: ['plugins/dsh-project-memory/index.js', 'memory/project-memory.sqlite3'],
  }))
  assert.equal(created, true)
  assert.equal(project.status, 'completed')
  reopen()
  store = f.store
  stats = store.stats()
  assert.deepEqual(stats.counts, { projects: 1, skills: 0, preferences: 0 })
  const loaded = store.get({ slug: 'dsh-project-memory' })
  assert.equal(loaded.name, 'DSH 项目记忆插件')
  assert.deepEqual(loaded.tech_stack, ['DSH 0.3', 'SQLite', 'Node.js'])
  assert.deepEqual(loaded.pitfalls, ['FTS5 默认分词对中文不友好，改用应用层关键词与二元组打分。'])
  assert.match(loaded.summary, /SQLite/)
})

test('search ranks matching projects using Chinese and English keywords', (t) => {
  const { store } = fixture(t)
  const memory = store.save(completeProject({
    name: 'DSH 项目记忆插件',
    summary: '用 SQLite 存储智能体的项目经历，并支持动态发布 skill。',
    domain: 'DSH 插件',
    tech_stack: ['SQLite', 'Node.js', 'DSH'],
    tags: ['记忆', '插件', '工作流'],
    process: '用 memory_search 检索历史项目，用 memory_save 保存项目经验。',
    outcome: '',
    lessons: '插件工具要与系统提示配合，才不会闲置。',
  })).project
  const dashboard = store.save(completeProject({
    name: '销售数据仪表盘',
    summary: '把 Excel 月报转换成自动更新的可视化仪表盘。',
    domain: '数据分析',
    tech_stack: ['Excel', 'Python', 'Pandas'],
    tags: ['报表', '可视化'],
    process: '清洗 Excel 数据后生成图表。',
    outcome: '月度更新成功。',
  })).project

  assert.equal(store.search('sqlite').results[0].id, memory.id)
  assert.equal(store.search('SQLITE 记忆插件').results[0].id, memory.id)
  assert.equal(store.search('excel 仪表盘').results[0].id, dashboard.id)
  assert.equal(store.search('智能体记忆插件').results[0].id, memory.id)
  assert.equal(store.search('完全不存在的词xyz').results.length, 0)
  assert.equal(store.search('', { limit: 1 }).results.length, 1)
  assert.equal(store.search('', { limit: 10 }).results.length, 2)
  const compact = store.search('plugin 记忆')
  assert.ok(compact.terms.includes('记忆'))
  assert.ok(compact.terms.includes('plugin'))
})

test('updates only supplied fields and avoids duplicate name-based records', (t) => {
  const { store } = fixture(t)
  const first = store.save(completeProject({
    name: 'Alpha Project',
    summary: 'A first summary.',
    domain: 'tools',
    tech_stack: ['Node.js'],
    pitfalls: ['first pitfall'],
    outcome: '',
    lessons: 'original lesson',
  }))
  assert.equal(first.created, true)
  const updated = store.save({ id: first.project.id, lessons: 'updated lesson' })
  assert.equal(updated.created, false)
  assert.equal(updated.project.id, first.project.id)
  assert.equal(updated.project.summary, 'A first summary.')
  assert.deepEqual(updated.project.tech_stack, ['Node.js'])
  assert.deepEqual(updated.project.pitfalls, ['first pitfall'])
  assert.equal(updated.project.lessons, 'updated lesson')

  const sameName = store.save({ name: 'alpha project', summary: 'Trying to duplicate.' })
  assert.equal(sameName.created, false)
  assert.equal(sameName.project.id, first.project.id)
  assert.equal(sameName.project.summary, 'Trying to duplicate.')
  assert.equal(store.stats().counts.projects, 1)

  const second = store.save(completeProject({
    name: 'Alpha Project!',
    summary: 'Different name, colliding slug.',
    process: 'Second process.',
    outcome: 'Second outcome.',
  }))
  assert.equal(second.created, true)
  assert.notEqual(second.project.slug, first.project.slug)
  assert.equal(second.project.slug, 'alpha-project-2')
  assert.equal(store.stats().counts.projects, 2)

  assert.throws(() => store.save({ name: 'Bad', summary: 'x'.repeat(601) }), /summary must be at most 600/)
  assert.throws(() => store.save({ name: 'No Summary' }), /summary is required/)
  assert.throws(() => store.save({ name: 'Bad Status', summary: 'ok', status: 'done' }), /status must be one of/)
  assert.throws(() => store.save({ id: 99999, lessons: 'missing' }), /was not found/)
  assert.throws(() => store.save({ name: 'Bad Slug', summary: 'ok', slug: 'Bad Slug!' }), /kebab-case/)
})

test('completed project memories must have classification, method, and evidence or learning', (t) => {
  const { store } = fixture(t)
  assert.throws(
    () => store.save({ name: 'Only Summary', summary: 'Nothing else was recorded.' }),
    /completed project memory needs classification/,
  )
  assert.throws(
    () => store.save({ name: 'No Method', summary: 'Only a domain.', domain: 'tools', outcome: 'Done.' }),
    /completed project memory needs a reusable method/,
  )
  assert.throws(
    () => store.save({ name: 'No Evidence', summary: 'Only a method.', domain: 'tools', process: 'Did the steps.' }),
    /completed project memory needs evidence or learning/,
  )
  const active = store.save({ name: 'Active Project', summary: 'A milestone is still in progress.', status: 'active' })
  assert.equal(active.created, true)
  assert.equal(active.project.completed_at, null)
  assert.throws(() => store.save({ id: active.project.id, status: 'completed' }), /needs classification/)
  const completed = store.save({
    id: active.project.id,
    status: 'completed',
    tags: ['milestone'],
    solution: 'A verified approach.',
    lessons: 'What made it work.',
  })
  assert.equal(completed.project.status, 'completed')
  assert.ok(completed.project.completed_at)
  assert.equal(completed.project.lessons, 'What made it work.')
})

test('returns full detail Markdown and respects max_chars truncation', (t) => {
  const { store } = fixture(t)
  const project = store.save(completeProject({
    name: 'Detail Test',
    summary: 'Checks detail formatting.',
    domain: 'testing',
    tech_stack: ['SQLite'],
    problem: 'Problem text',
    process: 'P'.repeat(1500),
    solution: 'Solution text',
    outcome: 'Outcome text',
    pitfalls: ['Pitfall one', 'Pitfall two'],
    lessons: 'Lesson text',
    files: ['src/a.js'],
  })).project
  const full = store.formatProjectMarkdown(store.get({ id: project.id }))
  assert.equal(full.truncated, false)
  assert.match(full.markdown, /## 技术栈/)
  assert.match(full.markdown, /## 过程与架构/)
  assert.match(full.markdown, /- Pitfall two/)
  const clipped = store.formatProjectMarkdown(store.get({ id: project.id }), { maxChars: 1000 })
  assert.equal(clipped.truncated, true)
  assert.match(clipped.markdown, /内容已截断/)
  assert.ok(clipped.markdown.length < full.markdown.length)
})

test('publishes a curated skill bundle and serves it through the skill provider', async (t) => {
  const { store, dir } = fixture(t)
  const project = store.save(completeProject({
    name: 'SQLite Memory Plugin',
    summary: 'Adds durable project memory to a DSH agent.',
    domain: 'DSH',
    tech_stack: ['DSH', 'SQLite'],
    process: 'Register tools, inject a short prompt section, and expose generated skills through a provider.',
    outcome: 'Unit tests pass.',
    lessons: 'Invalidate the provider after writing SKILL.md.',
    pitfalls: ['Forgetting invalidation leaves the model catalog stale.'],
  })).project
  const skillsDir = path.join(dir, 'skills')
  const published = store.publishSkill(curatedSkill({
    project_id: project.id,
    name: 'dsh-sqlite-memory-plugin',
    description: 'Build a SQLite-backed memory plugin for DSH.',
    when_to_use: 'When an agent needs durable project memory and dynamic skills.',
    instructions: '# Curated method\n\n1. Create tables.\n2. Register tools.\n3. Publish a skill only after the reuse check passes.',
  }))
  assert.equal(published.version, 1)
  assert.equal(published.created, true)
  const skillFile = path.join(skillsDir, 'dsh-sqlite-memory-plugin', 'SKILL.md')
  const referenceFile = path.join(skillsDir, 'dsh-sqlite-memory-plugin', 'reference.md')
  assert.equal(fs.existsSync(skillFile), true)
  assert.equal(fs.existsSync(referenceFile), true)
  const parsed = parseSkillFile(fs.readFileSync(skillFile, 'utf8'))
  assert.equal(parsed.name, 'dsh-sqlite-memory-plugin')
  assert.equal(parsed.description, 'Build a SQLite-backed memory plugin for DSH.')
  assert.equal(parsed.whenToUse, 'When an agent needs durable project memory and dynamic skills.')
  assert.equal(parsed.metadata.managed_by, 'dsh-project-memory')
  assert.ok(parsed.body.startsWith('## Agent 执行指令（必须遵守）'))
  assert.ok(parsed.body.indexOf('## Agent 执行指令（必须遵守）') < parsed.body.indexOf('# Curated method'))
  assert.ok(parsed.body.includes('memory_save({'))
  assert.ok(parsed.body.includes('"reuse_check": true'))
  assert.match(parsed.body, /# Curated method\n\n1\. Create tables\.\n2\. Register tools\.\n3\. Publish a skill only after the reuse check passes\./)
  assert.match(parsed.body, /reference\.md/)
  assert.match(fs.readFileSync(referenceFile, 'utf8'), /## 可复用经验/)

  const factory = createMemorySkillProvider({ skillsDir, providerName: 'project-memory' })
  const provider = factory({ signal: new AbortController().signal, invalidate() {} })
  assert.equal(provider.name, 'project-memory')
  const candidates = await provider.list({})
  assert.equal(candidates.length, 1)
  const candidate = candidates[0]
  assert.equal(candidate.name, 'dsh-sqlite-memory-plugin')
  assert.equal(candidate.provider, 'project-memory')
  assert.equal(candidate.rank, 450)
  assert.equal(candidate.resourceBase.kind, 'directory')
  assert.equal(candidate.resourceBase.path, path.join(skillsDir, 'dsh-sqlite-memory-plugin'))
  const loaded = await provider.get(candidate, {})
  assert.equal(loaded.name, 'dsh-sqlite-memory-plugin')
  assert.match(loaded.content, /1\. Create tables\./)
  assert.equal(loaded.resourceBase.path, candidate.resourceBase.path)

  const second = store.publishSkill(curatedSkill({
    project_id: project.id,
    name: 'dsh-sqlite-memory-plugin',
    instructions: '# Updated curated method\n\n1. Re-check the current environment.\n2. Run the smallest useful verification first.\n3. Update memory and republish only when the checks pass.',
  }))
  assert.equal(second.version, 2)
  assert.equal(second.updated, true)
  assert.equal((await provider.list({})).length, 1)
  const loadedAgain = await provider.get((await provider.list({}))[0], {})
  assert.match(loadedAgain.content, /# Updated curated method/)
  assert.equal(store.get({ id: project.id }).skills[0].version, 2)
})

test('skill publication requires curated instructions, routing metadata, and an explicit reuse check', (t) => {
  const { store, dir } = fixture(t)
  const project = store.save(completeProject({
    name: 'Curated Skill Gate',
    summary: 'Tests the anti-junk skill publication gate.',
    domain: 'quality',
    process: 'Reject raw dumps and require curated method text.',
    outcome: 'Gate validated.',
  })).project
  const base = curatedSkill({ project_id: project.id, name: 'curated-method' })

  assert.throws(() => store.publishSkill({ ...base, description: undefined }), /description is required/)
  assert.throws(() => store.publishSkill({ ...base, when_to_use: undefined }), /when_to_use is required/)
  assert.throws(() => store.publishSkill({ ...base, instructions: undefined }), /instructions are required/)
  assert.throws(() => store.publishSkill({ ...base, instructions: 'Too short.' }), /at least 80 characters/)
  assert.throws(() => store.publishSkill({ ...base, reuse_check: false }), /reuse_check=true is required/)
  assert.throws(() => store.publishSkill({ ...base, reuse_check: undefined }), /reuse_check=true is required/)
  assert.equal(store.stats().counts.skills, 0)

  const published = store.publishSkill(base)
  assert.equal(published.version, 1)
  const parsed = parseSkillFile(fs.readFileSync(path.join(dir, 'skills', 'curated-method', 'SKILL.md'), 'utf8'))
  assert.ok(parsed.body.startsWith('## Agent 执行指令（必须遵守）'))
  assert.ok(parsed.body.includes('# Curated method'))
  assert.ok(parsed.body.includes('不得跳过、编造或假装执行'))
  assert.match(parsed.body, /来源：project-memory #\d+/)
})

test('protects unmanaged skills and requires overwrite when reassigning ownership', (t) => {
  const { store, dir } = fixture(t)
  const a = store.save(completeProject({ name: 'Project A', summary: 'First complete project.' })).project
  const b = store.save(completeProject({ name: 'Project B', summary: 'Second complete project.' })).project
  assert.throws(() => store.publishSkill({ project_id: a.id, name: 'Bad Name' }), /kebab-case/)
  assert.throws(() => store.publishSkill(curatedSkill({ project_id: 999, name: 'valid-name' })), /was not found/)
  assert.throws(() => store.publishSkill(curatedSkill({ name: 'no-project' })), /project_id or project_slug/)

  store.publishSkill(curatedSkill({ project_id: a.id, name: 'shared-skill' }))
  assert.throws(
    () => store.publishSkill(curatedSkill({ project_id: b.id, name: 'shared-skill' })),
    /already published from project/,
  )
  const reassigned = store.publishSkill(curatedSkill({ project_id: b.id, name: 'shared-skill', overwrite: true }))
  assert.equal(reassigned.project_id, b.id)
  assert.equal(reassigned.version, 2)

  const unmanagedDir = path.join(dir, 'skills', 'unmanaged-skill')
  fs.mkdirSync(unmanagedDir, { recursive: true })
  fs.writeFileSync(path.join(unmanagedDir, 'SKILL.md'), '---\nname: "unmanaged-skill"\ndescription: "Mine"\n---\n\nHand-written.\n')
  assert.throws(
    () => store.publishSkill(curatedSkill({ project_id: a.id, name: 'unmanaged-skill', overwrite: true })),
    /refusing to overwrite unmanaged skill/,
  )
  assert.match(fs.readFileSync(path.join(unmanagedDir, 'SKILL.md'), 'utf8'), /Hand-written\./)
})

test('stats lists the latest projects and published skills', (t) => {
  const { store } = fixture(t)
  const project = store.save(completeProject({ name: 'Stats Project', summary: 'Stats check.' })).project
  store.publishSkill(curatedSkill({ project_id: project.id, name: 'stats-skill' }))
  const stats = store.stats()
  assert.equal(stats.counts.projects, 1)
  assert.equal(stats.counts.skills, 1)
  assert.equal(stats.latest_projects[0].slug, 'stats-project')
  assert.deepEqual(stats.latest_projects[0].skill_names, ['stats-skill'])
  assert.equal(stats.skills[0].name, 'stats-skill')
  assert.ok(stats.database_bytes > 0)
})

test('saves, lists, filters, updates, pauses, and deletes user preferences', (t) => {
  const f = fixture(t)
  const { reopen } = f
  let store = f.store
  const global = store.savePreference({
    key: 'Reply-Language',
    title: '默认回复语言',
    category: '沟通与表达',
    content: '使用简体中文回复，先给结论再给必要细节。',
    rationale: '用户主要使用中文沟通。',
    evidence: '用户明确要求 agent 以后这样回复。',
  })
  assert.equal(global.created, true)
  assert.equal(global.preference.key, 'reply-language')
  assert.equal(global.preference.source, 'user')
  assert.equal(global.preference.strength, 'prefer')
  assert.equal(global.preference.scope_type, 'global')
  assert.equal(global.preference.scope_value, '')
  assert.equal(global.preference.enabled, true)

  const domain = store.savePreference({
    key: 'reply-language',
    title: '桌面端回复更简洁',
    category: '沟通与表达',
    content: '桌面端任务先给结果，再列必要步骤。',
    strength: 'must',
    scope_type: 'domain',
    scope_value: '桌面应用',
    source: 'agent',
  })
  assert.equal(domain.created, true)
  assert.equal(domain.preference.scope_type, 'domain')
  assert.equal(domain.preference.scope_value, '桌面应用')
  assert.equal(domain.preference.strength, 'must')

  const project = store.savePreference({
    key: 'ui-style',
    title: '记忆工坊界面风格',
    category: '审美与设计',
    content: '保持克制的蓝紫渐变与清晰留白。',
    scope_type: 'project',
    scope_value: '记忆工坊',
  })
  assert.equal(project.created, true)

  assert.throws(() => store.savePreference({
    key: 'reply-language',
    title: '重复',
    content: '重复',
  }), /already exists/)
  assert.throws(() => store.savePreference({ key: 'bad key', title: 'x', content: 'x' }), /no spaces/)
  assert.throws(() => store.savePreference({ key: 'scoped', title: 'x', content: 'x', scope_type: 'domain' }), /scope_value is required/)
  assert.throws(() => store.savePreference({ key: 'scoped', title: 'x', content: 'x', scope_value: 'nope' }), /global preferences/)
  assert.throws(() => store.savePreference({ key: 'bad-enabled', title: 'x', content: 'x', enabled: 'yes' }), /enabled must be a boolean/)
  assert.throws(() => store.savePreference({ key: 'bad-strength', title: 'x', content: 'x', strength: 'hard' }), /strength must be one of/)

  const all = store.listPreferences()
  assert.equal(all.total, 3)
  assert.equal(all.context, '')
  const annotated = store.listPreferences({ context: '正在做一个桌面应用，使用记忆工坊的风格', enabled: true })
  assert.equal(annotated.total, 3)
  const byKey = new Map(annotated.preferences.map((item) => [`${item.key}:${item.scope_type}`, item]))
  assert.equal(byKey.get('reply-language:global').applicable, true)
  assert.equal(byKey.get('reply-language:domain').applicable, true)
  assert.equal(byKey.get('ui-style:project').applicable, true)
  const unmatched = store.listPreferences({ context: '一个完全无关的任务' })
  assert.equal(unmatched.preferences.find((item) => item.scope_type === 'domain').applicable, false)
  assert.equal(unmatched.preferences.find((item) => item.scope_type === 'project').applicable, false)
  assert.equal(unmatched.preferences.find((item) => item.scope_type === 'global').applicable, true)
  assert.equal(store.listPreferences({ query: '简体中文' }).total, 1)
  assert.equal(store.listPreferences({ category: '审美与设计' }).total, 1)
  assert.equal(store.listPreferences({ scope_type: 'domain' }).total, 1)
  assert.equal(store.listPreferences({ strength: 'must' }).total, 1)

  const updated = store.savePreference({ id: global.preference.id, title: '回复语言（已确认）', enabled: false })
  assert.equal(updated.created, false)
  assert.equal(updated.preference.title, '回复语言（已确认）')
  assert.equal(updated.preference.content, global.preference.content)
  assert.equal(updated.preference.rationale, global.preference.rationale)
  assert.equal(updated.preference.enabled, false)
  assert.equal(store.listPreferences({ enabled: true }).total, 2)
  assert.equal(store.listPreferences({ enabled: false }).total, 1)
  assert.equal(store.listPreferences({ query: '简体中文', enabled: true }).total, 0)

  let stats = store.stats()
  assert.deepEqual(stats.counts, { projects: 0, skills: 0, preferences: 3 })
  assert.deepEqual(
    { enabled: stats.preference_summary.enabled, disabled: stats.preference_summary.disabled, must: stats.preference_summary.must, prefer: stats.preference_summary.prefer },
    { enabled: 2, disabled: 1, must: 1, prefer: 1 },
  )

  reopen()
  store = f.store
  assert.equal(store.listPreferences().total, 3)
  const deleted = store.deletePreference(global.preference.id)
  assert.equal(deleted.deleted, global.preference.id)
  assert.equal(deleted.preference.title, '回复语言（已确认）')
  assert.equal(store.getPreference(global.preference.id), null)
  assert.throws(() => store.deletePreference(global.preference.id), /was not found/)
  assert.throws(() => store.savePreference({ id: 99999, title: '不存在' }), /was not found/)
  stats = store.stats()
  assert.equal(stats.counts.preferences, 2)
  assert.equal(stats.preference_summary.enabled, 2)
})

test('migrates a v1 database to add preferences and preserves existing projects', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-project-memory-migrate-'))
  let store
  t.after(() => {
    try {
      store?.close()
    } catch {
      // Already closed.
    }
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const dbPath = path.join(dir, 'memory.sqlite3')
  const legacy = new DatabaseSync(dbPath)
  legacy.exec(`
    CREATE TABLE projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, summary TEXT NOT NULL,
      domain TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'completed', problem TEXT NOT NULL DEFAULT '',
      process TEXT NOT NULL DEFAULT '', solution TEXT NOT NULL DEFAULT '', outcome TEXT NOT NULL DEFAULT '',
      lessons TEXT NOT NULL DEFAULT '', pitfalls TEXT NOT NULL DEFAULT '[]', tech_stack TEXT NOT NULL DEFAULT '[]',
      tags TEXT NOT NULL DEFAULT '[]', files TEXT NOT NULL DEFAULT '[]', project_path TEXT NOT NULL DEFAULT '',
      session_id TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, completed_at TEXT
    );
    CREATE TABLE skills (
      name TEXT PRIMARY KEY, project_id INTEGER, description TEXT NOT NULL, when_to_use TEXT NOT NULL DEFAULT '',
      content TEXT NOT NULL, path TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    INSERT INTO projects (slug, name, summary, created_at, updated_at) VALUES ('legacy-project', 'Legacy Project', 'Kept through migration.', 'then', 'then');
    PRAGMA user_version = 1;
  `)
  legacy.close()
  store = new ProjectMemoryStore({ dbPath, skillsDir: path.join(dir, 'skills') })
  const stats = store.stats()
  assert.equal(stats.schema_version, 2)
  assert.deepEqual(stats.counts, { projects: 1, skills: 0, preferences: 0 })
  assert.equal(store.get({ slug: 'legacy-project' }).name, 'Legacy Project')
  const saved = store.savePreference({ key: 'lang', title: '语言', content: '使用中文。' })
  assert.equal(saved.created, true)
  assert.equal(store.stats().counts.preferences, 1)
})
