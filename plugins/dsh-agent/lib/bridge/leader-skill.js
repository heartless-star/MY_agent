import fs from 'node:fs'
import path from 'node:path'

export const LEADER_SKILL_MAX_BYTES = 262144
const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export class LeaderSkillError extends Error {
  constructor(message) {
    super(message)
    this.name = 'LeaderSkillError'
  }
}

/**
 * Parse the small YAML frontmatter subset used by SKILL.md files.
 * Expected fields: name, description, optional whenToUse.
 * @param {string} text
 * @returns {{ name: string, description: string, whenToUse: string, content: string }}
 */
export function parseLeaderSkill(text) {
  return parseSkillMarkdown(text, 'Leader Skill')
}

/**
 * Parse one SKILL.md file (same subset) with an operator-facing label.
 * @param {string} text
 * @param {string} [label]
 * @returns {{ name: string, description: string, whenToUse: string, content: string }}
 */
export function parseSkillMarkdown(text, label = 'Skill') {
  const normalized = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) {
    throw new LeaderSkillError(`${label} 缺少 YAML frontmatter（必须以 --- 开头）`)
  }
  const end = normalized.indexOf('\n---\n', 4)
  if (end === -1) {
    throw new LeaderSkillError(`${label} 的 YAML frontmatter 缺少结束分隔线 ---`)
  }
  const header = normalized.slice(4, end)
  const fields = {}
  for (const line of header.split('\n')) {
    if (!line.trim() || /^[ \t]/.test(line)) continue
    const match = /^([A-Za-z][A-Za-z0-9_-]*):(?:[ \t]*(.*))?$/.exec(line)
    if (!match) continue
    fields[match[1]] = parseScalar(match[2] ?? '')
  }
  const name = typeof fields.name === 'string' ? fields.name.trim() : ''
  const description = typeof fields.description === 'string' ? fields.description.trim() : ''
  const whenToUse = typeof fields.whenToUse === 'string' ? fields.whenToUse.trim() : ''
  if (!name) throw new LeaderSkillError(`${label} frontmatter 缺少 name`)
  if (!SKILL_NAME_RE.test(name)) throw new LeaderSkillError(`${label} name 必须是 kebab-case：${name}`)
  if (!description) throw new LeaderSkillError(`${label} frontmatter 缺少 description`)
  const content = normalized.slice(end + 5).trim()
  if (!content) throw new LeaderSkillError(`${label} 正文为空`)
  return { name, description, whenToUse, content }
}

function parseScalar(raw) {
  const value = String(raw ?? '').trim()
  if (value.startsWith('"')) {
    try {
      return JSON.parse(value)
    } catch {
      return value.replace(/^"|"$/g, '')
    }
  }
  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replace(/''/g, "'")
  }
  return value
}

/**
 * Read and validate one Leader Skill file without installing it anywhere.
 * @param {string} filePath
 */
export function loadLeaderSkillFile(filePath) {
  return loadWorkspaceSkillFile(filePath, 'Leader Skill')
}

/**
 * Read and validate one workspace skill file without installing it anywhere.
 * @param {string} filePath
 * @param {string} [label]
 */
export function loadWorkspaceSkillFile(filePath, label = 'Skill') {
  const file = path.resolve(String(filePath || ''))
  let stat
  try {
    stat = fs.statSync(file)
  } catch {
    throw new LeaderSkillError(`未找到 ${label} 文件：${file}`)
  }
  if (!stat.isFile()) throw new LeaderSkillError(`${label} 路径不是文件：${file}`)
  if (stat.size > LEADER_SKILL_MAX_BYTES) {
    throw new LeaderSkillError(`${label} 文件过大（上限 ${LEADER_SKILL_MAX_BYTES} 字节）：${file}`)
  }
  let text
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch (error) {
    throw new LeaderSkillError(`无法读取 ${label} 文件：${error instanceof Error ? error.message : String(error)}`)
  }
  const parsed = parseSkillMarkdown(text, label)
  return {
    ...parsed,
    file,
    dir: path.dirname(file),
    size: Buffer.byteLength(text, 'utf8'),
    modifiedAt: stat.mtimeMs,
  }
}

/**
 * Public metadata for HTTP responses; the skill body stays on the Host.
 * @param {{ name: string, description: string, whenToUse?: string, file: string, dir: string, size: number, modifiedAt: number }} skill
 */
export function publicLeaderSkill(skill) {
  return {
    name: skill.name,
    description: skill.description,
    ...(skill.whenToUse ? { whenToUse: skill.whenToUse } : {}),
    file: skill.file,
    dir: skill.dir,
    size: skill.size,
    modifiedAt: skill.modifiedAt,
  }
}
