/**
 * Agent-facing current-activity declaration.
 *
 * Agents call `report_agent_status` at stage boundaries and while waiting or
 * blocked. The bridge keeps the latest declaration per session and includes it
 * in snapshots and Agent Leader payloads so both dashboard surfaces can show
 * what an agent says it is doing right now.
 */

export const AGENT_STATUS_PHASES = [
  'planning',
  'researching',
  'implementing',
  'testing',
  'waiting',
  'blocked',
  'done',
]

const MAX_STATUS_CHARS = 240
const MAX_DETAIL_CHARS = 1000

const PHASE_LABELS = {
  planning: '规划',
  researching: '调研',
  implementing: '实现',
  testing: '验证',
  waiting: '等待',
  blocked: '阻塞',
  done: '完成',
}

export function agentStatusPhaseLabel(phase) {
  return PHASE_LABELS[phase] || phase || ''
}

export function normalizeAgentStatusInput(input) {
  const status = String(input?.status ?? '').replace(/\s+/g, ' ').trim()
  if (!status) throw new Error('status 不能为空：请用一句面向用户的话声明你此刻正在做什么')
  if (status.length > MAX_STATUS_CHARS) throw new Error(`status 不能超过 ${MAX_STATUS_CHARS} 个字符`)
  let phase = null
  if (input?.phase !== undefined && input.phase !== null && input.phase !== '') {
    if (!AGENT_STATUS_PHASES.includes(input.phase)) {
      throw new Error(`phase 必须是以下之一：${AGENT_STATUS_PHASES.join(', ')}`)
    }
    phase = input.phase
  }
  let detail = null
  if (input?.detail !== undefined && input.detail !== null && input.detail !== '') {
    detail = String(input.detail).trim()
    if (detail.length > MAX_DETAIL_CHARS) throw new Error(`detail 不能超过 ${MAX_DETAIL_CHARS} 个字符`)
  }
  return { status, phase, detail }
}

/**
 * Register the model-visible tool that lets any live Agent declare its state.
 * @param {any} ctx
 * @param {any} bridge
 */
export function installAgentStatusTool(ctx, bridge) {
  if (!ctx?.tools?.register || !bridge?.reportAgentStatus) return null
  return ctx.tools.register({
    name: 'report_agent_status',
    description: 'Declare in one concise user-facing sentence what you are doing right now, so the Agent Dashboard can show the live activity to the user. Call this when you start work, switch phase (planning / researching / implementing / testing), when waiting for the user or a teammate, when blocked, and when finished. Report only the real current activity; do not wait until the end to report. This is display state only and does not end your turn or change task state.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        status: {
          type: 'string',
          description: `One short user-facing sentence describing what you are doing now (max ${MAX_STATUS_CHARS} characters).`,
        },
        phase: {
          type: 'string',
          enum: AGENT_STATUS_PHASES,
          description: 'Optional coarse phase for dashboard styling.',
        },
        detail: {
          type: 'string',
          description: `Optional supporting detail (max ${MAX_DETAIL_CHARS} characters).`,
        },
      },
      required: ['status'],
    },
    host: 'independent',
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{
        type: 'text',
        text: `已向仪表盘声明当前状态${value?.phase ? `（${agentStatusPhaseLabel(value.phase)}）` : ''}：${value?.status || ''}`,
      }],
    },
    async execute(args, exec) {
      const agent = exec?.agent
      if (!agent) throw new Error('report_agent_status 只能由正在运行的 Agent 调用')
      return bridge.reportAgentStatus(agent, args ?? {})
    },
    presentCall(args) {
      const label = args?.status ? String(args.status) : '声明当前状态'
      return { card: 'generic', title: label, kind: 'other' }
    },
  })
}

export const AGENT_STATUS_GUIDANCE = `## Agent 状态声明（必须执行）

在开始处理任务、切换阶段、等待用户回答或队友、遇到阻塞以及任务完成时，调用 \`report_agent_status({ "status": "一句面向用户的话", "phase": "planning|researching|implementing|testing|waiting|blocked|done", "detail": "可选补充" })\`，把你此刻真实正在做的事同步到仪表盘。状态要具体、简短、面向用户，例如“正在读取接口实现并定位测试失败原因”“正在等待你确认压缩阈值”；进入新阶段立即更新，不要等全部完成才汇报。等待或阻塞时也要如实声明。这个工具只更新展示状态，不会结束你的轮次或改变任务进度。`
