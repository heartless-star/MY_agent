export const MANAGED_BY = 'dsh-project-memory'
export const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Parse the small YAML frontmatter subset emitted by this plugin.
 * @param {string} text
 * @returns {{ name: string, description: string, whenToUse?: string, metadata?: Record<string, string>, body: string } | null}
 */
export function parseSkillFile(text) {
  const normalized = String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) return null
  const end = normalized.indexOf('\n---\n', 4)
  if (end === -1) return null
  const header = normalized.slice(4, end)
  const fields = {}
  const metadata = {}
  let inMetadata = false
  for (const line of header.split('\n')) {
    if (!line.trim()) continue
    if (/^[ \t]/.test(line)) {
      if (!inMetadata) continue
      const nested = /^[ \t]+([A-Za-z][A-Za-z0-9_-]*):[ \t]*(.*)$/.exec(line)
      if (nested) metadata[nested[1]] = parseScalar(nested[2])
      continue
    }
    inMetadata = false
    const match = /^([A-Za-z][A-Za-z0-9_-]*):(?:[ \t]*(.*))?$/.exec(line)
    if (!match) continue
    const key = match[1]
    const raw = match[2] ?? ''
    if (key === 'metadata' && raw.trim() === '') {
      inMetadata = true
      continue
    }
    fields[key] = parseScalar(raw)
  }
  if (typeof fields.name !== 'string' || typeof fields.description !== 'string') return null
  return {
    name: fields.name.trim(),
    description: fields.description.trim(),
    ...(typeof fields.whenToUse === 'string' && fields.whenToUse.trim()
      ? { whenToUse: fields.whenToUse.trim() }
      : {}),
    ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
    body: normalized.slice(end + 5).trim(),
  }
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
  if (value === 'true') return true
  if (value === 'false') return false
  return value
}

/**
 * Serialize a generated skill bundle entry. JSON strings are valid double-quoted YAML scalars.
 * @param {{ name: string, description: string, whenToUse?: string, projectId: number, content: string }} input
 */
export function serializeSkillFile({ name, description, whenToUse, projectId, content }) {
  return [
    '---',
    `name: ${JSON.stringify(name)}`,
    `description: ${JSON.stringify(description)}`,
    ...(whenToUse ? [`whenToUse: ${JSON.stringify(whenToUse)}`] : []),
    'metadata:',
    `  managed_by: ${JSON.stringify(MANAGED_BY)}`,
    `  project_id: ${projectId}`,
    '---',
    '',
    String(content).trim(),
    '',
  ].join('\n')
}

/**
 * Add source attribution to caller-provided instructions without rewriting them.
 * @param {string} instructions
 * @param {Record<string, any>} project
 */
export function appendSourceFooter(instructions, project) {
  return [
    ...buildAgentProtocol(project),
    '',
    instructions.trim(),
    '',
    '---',
    '',
    `来源：project-memory #${project.id}（\`${project.slug}\`）。完整项目记录见本目录 \`reference.md\`；请按当前环境验证后再复用。`,
  ].join('\n')
}

/**
 * Explicit, imperative protocol prepended to every generated skill so later agents do not depend on
 * natural-language triggers or informal phrasing.
 * @param {Record<string, any>} project
 */
function buildAgentProtocol(project) {
  return [
    '## Agent 执行指令（必须遵守）',
    '',
    `1. 【先读档案】执行本 skill 前，必须调用 \`memory_get({ "id": ${project.id} })\` 读取来源项目记忆；如果当前是新项目或需要查找其他相似经验，还必须在首个执行动作前调用 \`memory_search({ "query": "<2–5 个聚焦关键词>" })\`，命中后逐个 \`memory_get\`。`,
    '2. 【按步骤执行】严格按照下方提供的 skill 正文执行，并把其中的验收/验证要求作为完成门槛；版本、路径、命令和 API 必须按当前环境重新验证，不得照搬过时结论。',
    '3. 【收尾复盘】完成主体工作后，先自行总结：目标是否达成、验证证据是什么、哪些方法/坑点/取舍可迁移；复盘由你独立完成，不机械复述过程。',
    '4. 【自主判断是否沉淀】由你判断本次经验是否值得写入记忆或做成 Skill：只有当经验可复验、可迁移、能指导至少两个未来任务、与现有 Skill 不重复、不含敏感或一次性信息，且用户没有要求本轮不写入记忆或 Skill 时，才视情况保存或发布。保存记忆可调用 `memory_save({ "name": "<项目名>", "summary": "<1–2 句话>", "process": "...", "outcome": "...", "lessons": "..." })`（更新已有项目传 `id`）；发布 Skill 需调用 `memory_publish_skill({ "project_id": <项目 id>, "name": "<kebab-case>", "description": "...", "when_to_use": "...", "instructions": "<整理后的方法论正文>", "reuse_check": true })`。普通问答、一次性操作、没有新方法论，或用户明确说不要保存/不要发布时，不调用保存或发布工具，也不要为了走流程硬造 Skill。若来源记忆变化且 Skill 仍值得保留，再重新发布刷新版本。',
    '5. 【禁止】不得跳过、编造或假装执行上述工具调用；无法调用工具时明确报告缺失。决定不写入记忆或不发布 Skill 时，在回复中用一两句话说明复盘结论与理由即可；未实际调用工具不得声称已保存或已发布。',
  ]
}
