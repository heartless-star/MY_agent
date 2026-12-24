/**
 * Pure session activity tracker for the DSH Agent Bridge.
 *
 * DSH's durable session log is the source of truth. This tracker only keeps a
 * bounded, derived cache of the latest human-readable activity per session so
 * the desktop dashboard can show live state without replaying whole logs.
 */

const HANDLED_SESSION_EVENTS = new Set([
  'turn/start',
  'turn/end',
  'step/start',
  'step/end',
  'user/message',
  'assistant/message',
  'tool/call',
  'tool/result',
  'command/run',
  'command/done',
  'session/title',
])

const REFRESH_SESSION_EVENTS = new Set([
  'turn/start',
  'turn/end',
  'user/message',
  'assistant/message',
  'session/title',
  'command/done',
])

const TURN_REASON_LABELS = {
  completed: '完成',
  aborted: '已中止',
  blocked: '被拦截',
  error: '出错',
  'max-tokens': '达到输出上限',
  interrupted: '被中断',
  forked: '已分叉',
}

export function clipText(value, max = 180) {
  const normalized = String(value ?? '').replace(/\s+/g, ' ').trim()
  if (!normalized) return ''
  if (normalized.length <= max) return normalized
  return `${normalized.slice(0, Math.max(1, max - 1))}…`
}

export function textFromContent(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (!block || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    else if (block.type === 'tool-call' && typeof block.name === 'string') parts.push(`调用 ${block.name}`)
    else if (block.type === 'image') parts.push('[图片]')
    else if (block.type === 'file') parts.push(`[文件${block.name ? ` ${block.name}` : ''}]`)
  }
  return parts.join('\n')
}

export function messageText(message) {
  if (!message || typeof message !== 'object') return ''
  return textFromContent(message.content)
}

function errorText(error) {
  if (error && typeof error === 'object' && typeof error.message === 'string') return error.message
  return String(error ?? '未知错误')
}

function safeString(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * Track live and recently-seen sessions plus a bounded global activity ring.
 */
export class ActivityTracker {
  constructor({ maxEvents = 80, now = () => Date.now() } = {}) {
    this.maxEvents = Math.max(1, Number(maxEvents) || 80)
    this.now = now
    this.trackers = new Map()
    this.events = []
    this.nextEventId = 1
  }

  ensure(sessionId, seed = {}) {
    const id = String(sessionId)
    let tracker = this.trackers.get(id)
    if (!tracker) {
      tracker = {
        sessionId: id,
        title: null,
        live: false,
        status: 'cold',
        turn: null,
        step: null,
        currentTool: null,
        activeTools: new Map(),
        lastActivity: null,
        lastUserText: null,
        lastAssistantText: null,
        lastError: null,
        lastEventAt: null,
        lastEventType: null,
      }
      this.trackers.set(id, tracker)
    } else if (seed && typeof seed === 'object') {
      // Seed only fills gaps; live event-derived state always wins.
      if (seed.live === true) tracker.live = true
      if (seed.status && tracker.status === 'cold') tracker.status = seed.status
      if (seed.title && !tracker.title) tracker.title = seed.title
    }
    if (seed && typeof seed === 'object' && tracker.live !== true) {
      if (seed.live === true) tracker.live = true
      if (seed.status && tracker.status === 'cold') tracker.status = seed.status
      if (seed.title && !tracker.title) tracker.title = seed.title
    }
    return tracker
  }

  get(sessionId) {
    return this.trackers.get(String(sessionId))
  }

  addActivity(sessionId, kind, text, time = this.now()) {
    const activity = {
      id: this.nextEventId++,
      time,
      sessionId: String(sessionId),
      kind,
      text,
    }
    this.events.unshift(activity)
    if (this.events.length > this.maxEvents) this.events.length = this.maxEvents
    return activity
  }

  /**
   * Fold one committed session event into the derived cache.
   * @returns {{changed: boolean, activity: object | null, refresh: boolean}}
   */
  onSessionEvent(session, event) {
    const sessionId = String(session?.id ?? event?.data?.sessionId ?? '')
    const type = String(event?.type ?? '')
    if (!sessionId || !HANDLED_SESSION_EVENTS.has(type)) {
      return { changed: false, activity: null, refresh: false }
    }
    const tracker = this.ensure(sessionId)
    const data = event.data && typeof event.data === 'object' ? event.data : {}
    const time = Number.isFinite(event.time) ? event.time : this.now()
    // DSH injects runtime reminders as user/message events. They are model
    // context, not human prompts, so keep them out of the dashboard activity feed.
    if (type === 'user/message' && messageText(data).trimStart().startsWith('<system-reminder>')) {
      return { changed: false, activity: null, refresh: false }
    }
    tracker.lastEventAt = time
    tracker.lastEventType = type

    let activity = null
    let changed = true

    if (type === 'turn/start') {
      tracker.turn = Number.isFinite(data.turn) ? data.turn : tracker.turn
      tracker.step = null
      tracker.currentTool = null
      tracker.activeTools.clear()
      tracker.lastError = null
      activity = this.addActivity(sessionId, 'turn-start', `开始第 ${tracker.turn ?? '?'} 轮`, time)
    } else if (type === 'turn/end') {
      tracker.turn = Number.isFinite(data.turn) ? data.turn : tracker.turn
      tracker.step = null
      if (Number.isFinite(data.step)) tracker.step = data.step
      tracker.currentTool = null
      tracker.activeTools.clear()
      const reason = data.reason && typeof data.reason === 'object' ? data.reason.kind : 'completed'
      if (reason === 'error' && data.reason?.error?.message) tracker.lastError = String(data.reason.error.message)
      activity = this.addActivity(
        sessionId,
        'turn-end',
        `第 ${data.turn ?? tracker.turn ?? '?'} 轮结束（${TURN_REASON_LABELS[reason] ?? reason}）`,
        time,
      )
    } else if (type === 'step/start') {
      tracker.step = Number.isFinite(data.step) ? data.step : tracker.step
    } else if (type === 'step/end') {
      if (Number.isFinite(data.step)) tracker.step = data.step
    } else if (type === 'user/message') {
      const text = messageText(data)
      tracker.lastUserText = text
      activity = this.addActivity(sessionId, 'user', `用户：${clipText(text) || '（空消息）'}`, time)
    } else if (type === 'assistant/message') {
      const text = messageText(data.message)
      tracker.lastAssistantText = text
      activity = this.addActivity(sessionId, 'assistant', `助手：${clipText(text) || '（无文本输出）'}`, time)
    } else if (type === 'tool/call') {
      const name = safeString(data.name) || '未知工具'
      const callId = String(data.callId ?? '')
      const args = clipText(data.arguments, 110)
      tracker.currentTool = name
      if (callId) tracker.activeTools.set(callId, name)
      activity = this.addActivity(sessionId, 'tool', `调用 ${name}${args ? ` · ${args}` : ''}`, time)
    } else if (type === 'tool/result') {
      const callId = String(data.message?.toolCallId ?? data.callId ?? '')
      const name = callId ? tracker.activeTools.get(callId) : null
      if (callId) tracker.activeTools.delete(callId)
      const remaining = Array.from(tracker.activeTools.values())
      tracker.currentTool = remaining.length ? remaining[remaining.length - 1] : null
      const failed = Boolean(data.error)
      const resultText = clipText(messageText(data.message), 120)
      if (failed) tracker.lastError = errorText(data.error)
      activity = this.addActivity(
        sessionId,
        failed ? 'error' : 'tool-result',
        `${failed ? '工具失败' : '工具完成'}${name ? ` ${name}` : ''}${resultText && !failed ? ` · ${resultText}` : ''}`,
        time,
      )
    } else if (type === 'command/run') {
      const args = safeString(data.args).trim()
      activity = this.addActivity(sessionId, 'command', `执行指令 /${safeString(data.name)}${args ? ` ${clipText(args, 120)}` : ''}`, time)
    } else if (type === 'command/done') {
      const failed = data.kind === 'error'
      const resultText = clipText(data.text, 140)
      if (failed) tracker.lastError = resultText || '指令执行失败'
      activity = this.addActivity(
        sessionId,
        failed ? 'error' : 'command-result',
        `指令${failed ? '失败' : '完成'}${resultText ? `：${resultText}` : ''}`,
        time,
      )
    } else if (type === 'session/title') {
      const title = safeString(data.title).trim()
      if (title) tracker.title = title
      changed = Boolean(title)
      activity = null
    }

    if (activity) tracker.lastActivity = activity
    return { changed, activity, refresh: REFRESH_SESSION_EVENTS.has(type) }
  }

  onAgentCreated(agent) {
    const tracker = this.ensure(agent.id)
    tracker.live = true
    tracker.status = agent.status === 'running' ? 'running' : 'idle'
    return tracker
  }

  onAgentStatus(agent, status) {
    const tracker = this.ensure(agent.id)
    let changed = false
    if (tracker.live !== true) {
      tracker.live = true
      changed = true
    }
    const next = status === 'running' ? 'running' : 'idle'
    if (tracker.status !== next) {
      tracker.status = next
      changed = true
    }
    return changed
  }

  onAgentDisposed(agentId) {
    const tracker = this.ensure(agentId)
    tracker.live = false
    tracker.status = 'cold'
    tracker.currentTool = null
    tracker.activeTools.clear()
    tracker.step = null
    return tracker
  }

  onAgentError(agentId, turn, step, error) {
    const tracker = this.ensure(agentId)
    const message = errorText(error)
    tracker.lastError = message
    tracker.lastEventType = 'agent/error'
    tracker.lastEventAt = this.now()
    if (Number.isFinite(turn)) tracker.turn = turn
    if (Number.isFinite(step)) tracker.step = step
    const activity = this.addActivity(tracker.sessionId, 'error', `运行出错：${clipText(message, 160)}`, tracker.lastEventAt)
    tracker.lastActivity = activity
    return activity
  }

  /**
   * Latest activity events with the current title of each session attached.
   */
  eventsSnapshot(titleFor = () => '') {
    return this.events.map((activity) => ({
      ...activity,
      sessionTitle: titleFor(activity.sessionId) || '',
    }))
  }
}
