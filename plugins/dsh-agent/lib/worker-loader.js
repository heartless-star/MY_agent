import { loadWorkspaceSkillFile } from './bridge/leader-skill.js'

export const WORKER_SKILL_SECTION_NAME = 'local-agent:worker-skill'
export const WORKER_SKILL_SECTION_ORDER = 860

/**
 * Only delegated children receive the Worker Skill automatically. Side/rewind
 * sessions sharing a parent history keep their normal composition.
 * @param {any} agent
 */
export function isSubagentAgent(agent) {
  const header = agent?.session?.header
  if (!header) return false
  if (header.origin === 'subagent') return true
  if (header.origin !== undefined) return false
  return Boolean(header.parentSession) || Number(agent?.options?.subagentDepth) > 0
}

function renderWorkerSkillSection(skill) {
  return [
    `# 已加载子智能体 Skill：${skill.name}（Worker）`,
    '',
    '以下 Worker Skill 已随你的创建自动加载并生效。请与 Leader 的任务简报一起遵守；如果其中内容与更高层用户要求、授权边界或事实冲突，以更高层要求为准并向 Leader 升级。',
    '',
    `<skill_content name="${skill.name}">`,
    '<skill_resources>',
    `Base directory for this skill: ${skill.dir}`,
    'Resolve relative paths mentioned in this skill against the base directory before using it. Load referenced resources only as needed.',
    '</skill_resources>',
    '',
    '<skill_instructions>',
    skill.content,
    '</skill_instructions>',
    '</skill_content>',
  ].join('\n')
}

/**
 * Install automatic Worker Skill loading for delegated subagents.
 *
 * On every `agent/created` whose Agent is a subagent, read the workspace
 * Worker Skill fresh, register it as an Agent-scoped runtime skill, and add its
 * rendered instructions as an Agent-scoped system prompt section before the
 * child's first prompt step. Non-subagent sessions are never touched. A
 * missing/invalid Worker Skill is logged and never blocks child creation.
 *
 * @param {any} ctx
 * @param {{ workerSkillFile?: string }} config
 */
export function installWorkerSkillLoader(ctx, config = {}) {
  const file = String(config.workerSkillFile || '')
  /** @type {Map<string, { agent: any, disposers: Array<() => void> }>} */
  const loaded = new Map()

  const warn = (message) => {
    try { ctx.logger?.warn?.(message) } catch {
      // Logging is best-effort and must not affect subagent creation.
    }
  }

  const unload = (agentOrId) => {
    const id = typeof agentOrId === 'string'
      ? agentOrId
      : String(agentOrId?.id ?? '')
    const record = loaded.get(id)
    if (!record) return
    if (agentOrId && typeof agentOrId === 'object' && record.agent !== agentOrId) return
    loaded.delete(id)
    for (const dispose of record.disposers.splice(0)) {
      try { dispose() } catch {}
    }
  }

  const loadIntoChild = (agent) => {
    if (!isSubagentAgent(agent)) return false
    const id = String(agent.id)
    const existing = loaded.get(id)
    if (existing?.agent === agent) return false
    if (existing) unload(existing.agent)

    let skill
    try {
      skill = loadWorkspaceSkillFile(file, 'Worker Skill')
    } catch (error) {
      warn(`worker skill 装载跳过（${id}）：${error instanceof Error ? error.message : String(error)}`)
      return false
    }

    const agentCtx = agent.ctx
    const getService = (name) => {
      try {
        if (typeof agentCtx?.get === 'function') return agentCtx.get(name)
        return agentCtx?.[name]
      } catch {
        return undefined
      }
    }
    const disposers = []
    let attached = 0

    const skills = getService('skills')
    if (skills && typeof skills.register === 'function') {
      try {
        const dispose = skills.register({
          name: skill.name,
          description: skill.description,
          ...(skill.whenToUse ? { whenToUse: skill.whenToUse } : {}),
          content: skill.content,
          source: 'runtime',
          provider: 'agent-dashboard',
          path: skill.file,
          resourceBase: { kind: 'directory', path: skill.dir },
          metadata: { loaded_by: 'agent-dashboard', loaded_for: 'subagent', loaded_at: new Date().toISOString() },
          invocation: { modelInvocable: true, userInvocable: true },
        })
        if (typeof dispose === 'function') disposers.push(dispose)
        attached += 1
      } catch (error) {
        warn(`worker skill 注册失败（${id}）：${error instanceof Error ? error.message : String(error)}`)
      }
    }

    const systemPrompt = getService('systemPrompt')
    if (systemPrompt && typeof systemPrompt.section === 'function') {
      try {
        const dispose = systemPrompt.section({
          name: WORKER_SKILL_SECTION_NAME,
          order: WORKER_SKILL_SECTION_ORDER,
          interpolate: false,
          text: renderWorkerSkillSection(skill),
        })
        if (typeof dispose === 'function') disposers.push(dispose)
        attached += 1
      } catch (error) {
        warn(`worker skill 提示段注册失败（${id}）：${error instanceof Error ? error.message : String(error)}`)
      }
    }

    if (attached === 0) {
      for (const dispose of disposers.splice(0)) {
        try { dispose() } catch {}
      }
      warn(`worker skill 未能装载到子智能体（${id}）：skills / systemPrompt 服务均不可用`)
      return false
    }

    loaded.set(id, { agent, disposers })
    return true
  }

  const onCreated = (payload) => {
    try { loadIntoChild(payload?.agent) } catch (error) {
      warn(`worker skill 自动装载异常：${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const onDisposed = (payload) => {
    try { unload(payload?.agent) } catch {}
  }

  ctx.on('agent/created', onCreated)
  ctx.on('agent/disposed', onDisposed)
  const cleanup = () => {
    for (const record of [...loaded.values()]) unload(record.agent)
    loaded.clear()
  }
  if (typeof ctx.effect === 'function') ctx.effect(() => cleanup, 'worker-loader:cleanup')
  else ctx.on('dispose', cleanup)

  // Also apply to subagents that are already live when the plugin reloads.
  try {
    const liveAgents = ctx.agents?.list?.() ?? []
    for (const agent of liveAgents) loadIntoChild(agent)
  } catch {
    // Existing live agents are best-effort; new children still receive the skill.
  }

  return () => {
    for (const record of [...loaded.values()]) unload(record.agent)
    loaded.clear()
  }
}
