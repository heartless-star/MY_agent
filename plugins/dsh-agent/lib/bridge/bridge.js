import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { ActivityTracker, clipText, messageText } from './tracker.js'
import { loadLeaderSkillFile, publicLeaderSkill } from './leader-skill.js'
import { normalizeAgentStatusInput } from '../status-reporter.js'

const BRIDGE_PROTOCOL = 1
const LOOPBACK_HOST = '127.0.0.1'
const DEFAULT_REFRESH_TIMEOUT_MS = 5000
const DEFAULT_ACTION_TIMEOUT_MS = 30000
const MAX_PROMPT_CHARS = 20000

class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function safeEqual(left, right) {
  const a = crypto.createHash('sha256').update(String(left ?? '')).digest()
  const b = crypto.createHash('sha256').update(String(right ?? '')).digest()
  return crypto.timingSafeEqual(a, b)
}

function normalizeError(error) {
  if (error instanceof Error) return error.message
  return String(error ?? '未知错误')
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function sendJson(res, status, payload) {
  if (res.writableEnded || res.destroyed) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(body)
}

function withTimeout(ms) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('操作超时')), ms)
  timer.unref?.()
  return {
    signal: controller.signal,
    clear: () => clearTimeout(timer),
  }
}

function titleFromSummary(summary) {
  const values = summary?.projections?.values
  if (!values || typeof values !== 'object') return ''
  if (typeof values.title === 'string') return values.title.trim()
  if (typeof values.title?.title === 'string') return values.title.title.trim()
  if (typeof values.sessionTitle?.title === 'string') return values.sessionTitle.title.trim()
  if (typeof values.sessionTitle === 'string') return values.sessionTitle.trim()
  return ''
}

function isHiddenOrigin(origin) {
  // DSH 的侧栏只展示普通会话与 rewind 分支；子智能体与 side 会话不在会话列表中。
  return origin === 'subagent' || origin === 'side'
}

function isHiddenOriginSummary(summary) {
  return isHiddenOrigin(summary?.origin)
}

function isHiddenOriginAgentRecord(agent) {
  return isHiddenOrigin(agent?.session?.header?.origin)
}

const MAX_CONVERSATION_ROUNDS = 30
const MAX_CONVERSATION_USER_CHARS = 2000
const MAX_CONVERSATION_ASSISTANT_CHARS = 6000

function clipConversationText(text, max) {
  const value = String(text ?? '').trim()
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}

function conversationMessageText(message, assistant = false) {
  if (!message || typeof message !== 'object') return ''
  if (typeof message.content === 'string') return message.content.trim()
  if (!Array.isArray(message.content)) return ''
  const parts = []
  for (const block of message.content) {
    if (!block || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
      parts.push(block.text)
    } else if (!assistant && block.type === 'image') {
      parts.push('[图片]')
    } else if (!assistant && block.type === 'file') {
      parts.push(`[文件${block.name ? ` ${block.name}` : ''}]`)
    }
  }
  return parts.join('\n').trim()
}

/**
 * Group durable session events into user-visible conversation rounds. Only
 * text-bearing user/assistant messages are included; tool calls, compaction
 * markers, system reminders, and reasoning blocks never enter the output box.
 */
export function buildConversationRounds(events) {
  const rounds = new Map()
  let currentTurn = 0
  const ensureRound = (turn) => {
    const number = Number(turn)
    const safeTurn = Number.isFinite(number) && number >= 0 ? number : currentTurn
    let round = rounds.get(safeTurn)
    if (!round) {
      round = {
        turn: safeTurn,
        status: 'running',
        startedAt: null,
        endedAt: null,
        user: [],
        assistant: [],
      }
      rounds.set(safeTurn, round)
    }
    return round
  }
  for (const event of Array.isArray(events) ? events : []) {
    const type = event?.type
    const data = event?.data || {}
    if (type === 'turn/start') {
      const turn = Number(data.turn)
      currentTurn = Number.isFinite(turn) && turn > 0 ? turn : currentTurn + 1
      const round = ensureRound(currentTurn)
      round.startedAt = Number.isFinite(event.time) ? event.time : null
      round.status = 'running'
    } else if (type === 'turn/end') {
      const round = ensureRound(Number.isFinite(data.turn) ? data.turn : currentTurn)
      round.endedAt = Number.isFinite(event.time) ? event.time : null
      round.status = data.reason?.kind || 'completed'
    } else if (type === 'user/message') {
      const text = conversationMessageText(data, false)
      if (!text || text.startsWith('<system-reminder>')) continue
      const round = ensureRound(currentTurn)
      round.user.push({
        text: clipConversationText(text, MAX_CONVERSATION_USER_CHARS),
        time: Number.isFinite(event.time) ? event.time : null,
        seq: Number.isFinite(event.seq) ? event.seq : null,
      })
    } else if (type === 'assistant/message') {
      const text = conversationMessageText(data.message, true)
      if (!text) continue
      const round = ensureRound(Number.isFinite(data.turn) ? data.turn : currentTurn)
      round.assistant.push({
        text: clipConversationText(text, MAX_CONVERSATION_ASSISTANT_CHARS),
        time: Number.isFinite(event.time) ? event.time : null,
        seq: Number.isFinite(event.seq) ? event.seq : null,
      })
    }
  }
  return Array.from(rounds.values())
    .filter((round) => round.turn > 0 || round.user.length > 0 || round.assistant.length > 0)
    .sort((left, right) => left.turn - right.turn)
    .slice(-MAX_CONVERSATION_ROUNDS)
}

function readJsonBody(req, limit) {
  return new Promise((resolve, reject) => {
    let settled = false
    let size = 0
    const chunks = []
    const fail = (error) => {
      if (settled) return
      settled = true
      reject(error)
    }
    req.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > limit) {
        req.resume()
        fail(new HttpError(413, '请求体过大'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      if (!chunks.length) {
        reject(new HttpError(400, '请求体不能为空'))
        return
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        const parsed = JSON.parse(text)
        if (!isPlainObject(parsed)) {
          reject(new HttpError(400, '请求体必须是 JSON 对象'))
          return
        }
        resolve(parsed)
      } catch {
        reject(new HttpError(400, '请求体不是合法 JSON'))
      }
    })
    req.on('error', (error) => fail(error))
  })
}

/**
 * Local-only HTTP bridge between a running DSH Host and agent仪表盘.
 * It binds 127.0.0.1, authenticates with an ephemeral file-discovered token,
 * publishes snapshots over SSE, and exposes a small allow-listed action set.
 */
export class AgentBridge {
  constructor(ctx, config, meta = {}) {
    this.ctx = ctx
    this.config = config
    this.version = meta.version || '0.2.0'
    this.dshVersion = meta.dshVersion || null
    this.now = meta.now || (() => Date.now())
    this.token = meta.token || crypto.randomBytes(32).toString('hex')
    this.instanceId = meta.instanceId || crypto.randomUUID()
    this.startedAt = new Date().toISOString()
    this.tracker = new ActivityTracker({ maxEvents: config.maxEvents, now: this.now })
    this.leaderSkills = new Map()
    this.titleCache = new Map()
    this.summaries = []
    this.hiddenOriginSessionIds = new Set()
    this.agentStatuses = new Map()
    this.questionBridge = null
    this.revision = 0
    this.lastSnapshot = null
    this.lastFingerprint = ''
    this.sseClients = new Set()
    this.closed = false
    this.started = false
    this.server = null
    this.port = null
    this.refreshTimer = null
    this.publishTimer = null
    this.heartbeatTimer = null
    this.refreshing = null
    this.refreshAgain = false
    this.lastRefreshError = null
    this.startError = null
    this.internalError = null
  }

  seedExistingAgents() {
    let agents = []
    try {
      agents = this.ctx.agents?.list?.() ?? []
    } catch {
      agents = []
    }
    for (const agent of agents) {
      try {
        const tracker = this.tracker.onAgentCreated(agent)
        this.seedTurn(tracker, agent)
      } catch {
        // A malformed test/agent object must not prevent the bridge from starting.
      }
    }
  }

  seedTurn(tracker, agent) {
    if (!tracker || !agent?.session) return
    try {
      const boundary = this.ctx.agents?.turnBoundaryOf?.(agent.session)
      if (boundary && Number.isFinite(boundary.lastTurn) && boundary.lastTurn > 0 && tracker.turn == null) {
        tracker.turn = boundary.lastTurn
      }
    } catch {
      // Turn position is optional display metadata.
    }
  }

  onSessionEvent(session, event) {
    try {
      const result = this.tracker.onSessionEvent(session, event)
      if (result.refresh) this.scheduleRefresh(260)
      if (result.changed) {
        if (event?.type === 'session/title' && typeof event.data?.title === 'string') {
          const title = event.data.title.trim()
          if (title) this.titleCache.set(String(session.id), title)
        }
        this.schedulePublish(90)
      }
    } catch (error) {
      this.internalError = normalizeError(error)
    }
  }

  onAgentStatus(payload) {
    try {
      this.tracker.onAgentStatus(payload.agent, payload.status)
      this.scheduleRefresh(200)
      this.schedulePublish(80)
    } catch (error) {
      this.internalError = normalizeError(error)
    }
  }

  onAgentCreated(payload) {
    try {
      const tracker = this.tracker.onAgentCreated(payload.agent)
      this.seedTurn(tracker, payload.agent)
      this.scheduleRefresh(140)
      this.schedulePublish(80)
    } catch (error) {
      this.internalError = normalizeError(error)
    }
  }

  onAgentDisposed(payload) {
    try {
      const id = String(payload.agent?.id)
      this.tracker.onAgentDisposed(id)
      this.leaderSkills.delete(id)
      this.agentStatuses.delete(id)
      this.questionBridge?.onAgentDisposed(id)
      this.scheduleRefresh(140)
      this.schedulePublish(80)
    } catch (error) {
      this.internalError = normalizeError(error)
    }
  }

  onAgentError(payload) {
    try {
      this.tracker.onAgentError(payload.agent.id, payload.turn, payload.step, payload.error)
      this.schedulePublish(60)
    } catch (error) {
      this.internalError = normalizeError(error)
    }
  }

  schedulePublish(delay = 100) {
    if (this.closed) return
    clearTimeout(this.publishTimer)
    this.publishTimer = setTimeout(() => {
      this.publishTimer = null
      if (this.closed) return
      try {
        this.publish()
      } catch (error) {
        this.internalError = normalizeError(error)
      }
    }, delay)
    this.publishTimer.unref?.()
  }

  scheduleRefresh(delay = 200) {
    if (this.closed) return
    clearTimeout(this.refreshTimer)
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null
      if (!this.closed) void this.refreshSessions()
    }, delay)
    this.refreshTimer.unref?.()
  }

  resolveService(name) {
    try {
      if (typeof this.ctx.get === 'function') {
        const found = this.ctx.get(name)
        if (found !== undefined) return found
      }
    } catch {
      // Fall through to the property form.
    }
    return this.ctx[name]
  }

  sessionTitle(sessionId) {
    const tracker = this.tracker.get(sessionId)
    if (tracker?.title) return tracker.title
    const cached = this.titleCache.get(String(sessionId))
    if (cached) return cached
    return ''
  }

  async refreshSessions() {
    if (this.closed) return
    if (this.refreshing) {
      this.refreshAgain = true
      return this.refreshing
    }
    this.refreshing = this.performRefresh()
      .catch((error) => {
        this.lastRefreshError = normalizeError(error)
        this.schedulePublish(40)
      })
      .finally(() => {
        this.refreshing = null
        if (this.refreshAgain && !this.closed) {
          this.refreshAgain = false
          this.scheduleRefresh(0)
        }
      })
    return this.refreshing
  }

  async performRefresh() {
    const timeout = withTimeout(this.config.refreshTimeoutMs || DEFAULT_REFRESH_TIMEOUT_MS)
    try {
      const controller = this.resolveService('sessionController') || this.ctx.sessionController
      if (!controller?.list) throw new Error('sessionController.list 不可用')
      const value = await controller.list({}, timeout.signal)
      const allItems = Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : []
      this.hiddenOriginSessionIds = new Set(
        allItems
          .filter((item) => item && item.sessionId && isHiddenOriginSummary(item))
          .map((item) => String(item.sessionId)),
      )
      const items = allItems.filter((item) => !isHiddenOriginSummary(item))
      this.summaries = items
      const titles = new Map()
      const query = this.resolveService('sessionQuery')
      if (query?.readTitleSnapshots && items.length) {
        try {
          const results = await query.readTitleSnapshots(items.map((item) => item.sessionId), timeout.signal)
          for (const result of results ?? []) {
            if (result?.status === 'fulfilled' && result.value?.title?.title) {
              titles.set(String(result.sessionId), String(result.value.title.title).trim())
            }
          }
        } catch {
          // Titles are optional metadata; session state must still be published.
        }
      }
      for (const item of items) {
        const id = String(item.sessionId)
        if (!titles.has(id)) {
          const fromSummary = titleFromSummary(item)
          if (fromSummary) titles.set(id, fromSummary)
        }
      }
      this.titleCache = titles
      this.lastRefreshError = null
      this.schedulePublish(0)
    } finally {
      timeout.clear()
    }
  }

  /**
   * DSH 的“删除会话”在 Host 侧是归档（archiveSession），被归档的会话仍会出现在
   * sessionController.list() 中，只由 workspaceRegistry.archivedSessionIds 隐藏。
   * 因此仪表盘必须读取同一个归档集合，才能与 DSH 侧栏默认可见列表保持一致。
   */
  archivedSessionIds() {
    let registry
    try {
      registry = this.resolveService('workspaceRegistry') || this.ctx.workspaceRegistry
      const ids = registry?.archivedSessionIds
      if (!ids || typeof ids[Symbol.iterator] !== 'function') return new Set()
      return new Set(Array.from(ids, (id) => String(id)))
    } catch (error) {
      this.internalError = normalizeError(error)
      return new Set()
    }
  }

  setQuestionBridge(questionBridge) {
    this.questionBridge = questionBridge
    this.schedulePublish(0)
  }

  publicQuestions() {
    const raw = typeof this.questionBridge?.publicQuestions === 'function'
      ? this.questionBridge.publicQuestions()
      : []
    return raw.map((question) => ({
      ...question,
      sessionTitle: this.sessionTitle(question.sessionId) || question.sessionId,
    }))
  }

  async answerQuestion(questionId, answers) {
    if (!this.questionBridge?.answerQuestion) throw new Error('DSH 提问桥接不可用')
    return this.questionBridge.answerQuestion(questionId, answers)
  }

  reportAgentStatus(agent, rawInput) {
    const id = String(agent?.id ?? agent?.session?.id ?? '')
    if (!id) throw new Error('无法确定调用 report_agent_status 的会话')
    const parsed = normalizeAgentStatusInput(rawInput)
    const record = {
      sessionId: id,
      status: parsed.status,
      phase: parsed.phase,
      detail: parsed.detail,
      updatedAt: Date.now(),
    }
    this.agentStatuses.set(id, record)
    this.schedulePublish(0)
    return record
  }

  onWorkspaceArchiveChange(unarchiving = false) {
    // 归档事件在归档集合持久化之后触发；反向恢复事件在落盘之前触发，稍后再取一次列表。
    this.schedulePublish(unarchiving ? 160 : 0)
    this.scheduleRefresh(unarchiving ? 180 : 60)
  }

  buildSnapshot() {
    const summaries = new Map()
    const archivedSessionIds = this.archivedSessionIds()
    const hiddenSessionIds = new Set(this.hiddenOriginSessionIds || [])
    for (const id of archivedSessionIds) hiddenSessionIds.add(id)
    for (const summary of this.summaries) {
      if (!summary || !summary.sessionId) continue
      const id = String(summary.sessionId)
      if (isHiddenOriginSummary(summary) || summary.blank === true || archivedSessionIds.has(id)) {
        hiddenSessionIds.add(id)
        continue
      }
      summaries.set(id, summary)
    }
    let agents = []
    try {
      agents = this.ctx.agents?.list?.() ?? []
    } catch {
      agents = []
    }
    for (const agent of agents) {
      const id = String(agent.id)
      if (isHiddenOriginAgentRecord(agent) || archivedSessionIds.has(id) || hiddenSessionIds.has(id)) {
        hiddenSessionIds.add(id)
        continue
      }
      if (!summaries.has(id)) {
        let boundary = null
        try {
          boundary = this.ctx.agents?.turnBoundaryOf?.(agent.session)
        } catch {
          boundary = null
        }
        // 尚未产生任何轮次的空白会话不在 DSH 侧栏的默认列表中。
        const blank = boundary
          ? boundary.lastTurn === 0 && boundary.openTurnStartSeq === null
          : false
        if (blank) {
          hiddenSessionIds.add(id)
          continue
        }
        summaries.set(id, {
          sessionId: id,
          updatedAt: null,
          running: agent.status === 'running',
          agentAvailable: true,
          blank,
          cwd: agent.session?.header?.cwd,
        })
      }
    }

    const sessions = []
    for (const [id, summary] of summaries) {
      if (hiddenSessionIds.has(id)) continue
      let agent
      try {
        agent = this.ctx.agents?.get?.(id)
      } catch {
        agent = undefined
      }
      const tracker = this.tracker.get(id)
      const live = Boolean(agent || tracker?.live)
      let status
      if (live) {
        status = agent?.status ?? (tracker?.status === 'running' ? 'running' : 'idle')
      } else {
        status = 'cold'
      }
      const title = this.sessionTitle(id) || titleFromSummary(summary) || `未命名会话 · ${id.slice(-6)}`
      const cwd = agent?.session?.header?.cwd ?? summary.cwd ?? null
      let boundary = null
      if (agent) {
        try {
          boundary = this.ctx.agents?.turnBoundaryOf?.(agent.session)
        } catch {
          boundary = null
        }
      }
      const turn = tracker?.turn ?? boundary?.lastTurn ?? null
      sessions.push({
        id,
        title,
        cwd,
        status,
        running: status === 'running',
        live,
        active: Boolean(agent),
        blank: Boolean(summary.blank),
        turn,
        step: status === 'running' ? tracker?.step ?? null : null,
        currentTool: status === 'running' ? tracker?.currentTool ?? null : null,
        lastActivity: tracker?.lastActivity
          ? { kind: tracker.lastActivity.kind, text: tracker.lastActivity.text, time: tracker.lastActivity.time }
          : null,
        lastUserText: tracker?.lastUserText ? clipText(tracker.lastUserText, 400) : null,
        lastAssistantText: tracker?.lastAssistantText ? clipText(tracker.lastAssistantText, 600) : null,
        lastError: tracker?.lastError ? clipText(tracker.lastError, 400) : null,
        lastEventAt: tracker?.lastEventAt ?? null,
        updatedAt: Number.isFinite(summary.updatedAt) ? summary.updatedAt : tracker?.lastEventAt ?? null,
        declaredStatus: this.agentStatuses.get(id) || null,
      })
    }

    sessions.sort((left, right) => {
      if (left.running !== right.running) return left.running ? -1 : 1
      const timeDiff = (right.updatedAt || 0) - (left.updatedAt || 0)
      if (timeDiff !== 0) return timeDiff
      return left.title.localeCompare(right.title)
    })

    const counts = {
      total: sessions.length,
      running: sessions.filter((item) => item.status === 'running').length,
      idle: sessions.filter((item) => item.status === 'idle').length,
      cold: sessions.filter((item) => item.status === 'cold').length,
      live: sessions.filter((item) => item.live).length,
    }

    return {
      ok: true,
      bridge: {
        name: 'agent-bridge',
        version: this.version,
        protocol: BRIDGE_PROTOCOL,
        pid: process.pid,
        startedAt: this.startedAt,
        instanceId: this.instanceId,
        port: this.port,
      },
      dsh: { version: this.dshVersion },
      generatedAt: Date.now(),
      revision: this.revision,
      counts,
      sessions,
      questions: this.publicQuestions(),
      events: this.tracker
        .eventsSnapshot((sessionId) => this.sessionTitle(sessionId))
        .filter((event) => !hiddenSessionIds.has(String(event.sessionId))),
      error: this.lastRefreshError || null,
    }
  }

  validateSessionId(raw) {
    const id = typeof raw === 'string' ? raw.trim() : ''
    if (!id) throw new HttpError(400, '缺少 session_id')
    if (!/^[A-Za-z0-9._:-]{1,160}$/.test(id)) throw new HttpError(400, 'session_id 格式不合法')
    return id
  }

  /** Workspaces and all saved Agent preset modes for the new-session modal. */
  async collectSessionOptions() {
    const workspaces = []
    const registry = this.resolveService('workspaceRegistry') || this.ctx.workspaceRegistry
    if (registry?.list) {
      let rows
      try {
        rows = registry.list() || []
      } catch (error) {
        throw new HttpError(503, `读取 DSH 工作区失败：${normalizeError(error)}`)
      }
      for (const workspace of rows) {
        if (!workspace || workspace.id == null) continue
        let status = 'unknown'
        try {
          status = typeof workspace.status === 'function' ? await workspace.status() : 'ok'
        } catch {
          status = 'unknown'
        }
        workspaces.push({
          id: String(workspace.id),
          title: workspace.title || String(workspace.path || ''),
          path: workspace.path || '',
          status,
        })
      }
    }

    const presets = []
    let defaultPresetId = null
    const presetService = this.resolveService('agentPresets') || this.ctx.agentPresets
    if (presetService?.list) {
      let rows
      try {
        rows = await presetService.list() || []
      } catch (error) {
        throw new HttpError(503, `读取 DSH 模式失败：${normalizeError(error)}`)
      }
      for (const preset of rows) {
        if (!preset || !preset.id) continue
        presets.push({
          id: String(preset.id),
          name: preset.name || String(preset.id),
          description: preset.description || '',
          order: Number.isFinite(preset.order) ? preset.order : null,
          broken: preset.broken ? String(preset.broken) : null,
        })
      }
      try {
        const defaultPreset = await presetService.resolve?.()
        if (defaultPreset?.id) defaultPresetId = String(defaultPreset.id)
      } catch {
        // No configured default; the UI falls back to the first usable preset.
      }
    }
    presets.sort((left, right) => {
      if (left.order != null && right.order != null && left.order !== right.order) return left.order - right.order
      return left.name.localeCompare(right.name)
    })
    const usableWorkspaces = workspaces.filter((item) => item.status !== 'missing-dir')
    return {
      ok: true,
      workspaces,
      presets,
      defaultWorkspaceId: usableWorkspaces[0]?.id ?? null,
      defaultPresetId: defaultPresetId || presets.find((item) => !item.broken)?.id || null,
    }
  }

  async collectPlugins(agent, presetIdHint) {
    const result = {
      presetId: presetIdHint || null,
      presetName: null,
      compositionId: null,
      items: [],
      count: 0,
    }
    const presets = this.resolveService('agentPresets')
    if (!presets) return result
    let presetId = null
    try {
      presetId = presets.composedPreset?.(agent.ctx) ?? null
    } catch {
      presetId = null
    }
    if (!presetId) {
      try {
        presetId = presets.presetForSession?.(agent.session) ?? null
      } catch {
        presetId = null
      }
    }
    result.presetId = presetId || result.presetId
    let modules = null
    try {
      const inspections = presets.inspectCompositions?.(agent.ctx) ?? []
      if (Array.isArray(inspections) && inspections.length) {
        const chosen = inspections.find((item) => item.id === result.presetId) || inspections[inspections.length - 1]
        result.compositionId = chosen.id || result.presetId
        modules = Array.isArray(chosen.modules) ? chosen.modules : null
      }
    } catch {
      modules = null
    }
    if ((!modules || !modules.length) && typeof presets.compositionInventory === 'function') {
      try {
        const inventory = await presets.compositionInventory()
        const chosen = inventory.find((item) => item.id === result.presetId)
          || inventory.find((item) => item.isDefault)
          || inventory[0]
        if (chosen) {
          result.compositionId = chosen.id || result.presetId
          result.presetId = result.presetId || chosen.id || null
          modules = (chosen.rows || [])
            .filter((row) => row && row.enabled !== false)
            .map((row) => ({ moduleName: row.moduleName, entryId: row.entryId, fiberState: row.fiberState }))
        }
      } catch {
        // The plugin inventory is optional metadata; keep whatever inspection returned.
      }
    }
    if (result.presetId && typeof presets.resolve === 'function') {
      try {
        const preset = await presets.resolve(result.presetId)
        if (preset?.name) result.presetName = preset.name
      } catch {
        // A preset may no longer exist in the roster; the recorded id is still useful.
      }
    }
    const seen = new Set()
    for (const module of modules || []) {
      const moduleName = typeof module === 'string' ? module : module?.moduleName
      if (!moduleName) continue
      const shortName = String(moduleName).replace(/^@[^/]+\//, '')
      if (seen.has(shortName)) continue
      seen.add(shortName)
      result.items.push({
        moduleName: String(moduleName),
        name: shortName,
        entryId: typeof module === 'object' ? module.entryId || null : null,
      })
    }
    result.count = result.items.length
    return result
  }

  getAgentService(agent, name) {
    try {
      const agentCtx = agent?.ctx
      if (!agentCtx) return undefined
      if (typeof agentCtx.get === 'function') return agentCtx.get(name)
      return agentCtx[name]
    } catch {
      return undefined
    }
  }

  /** Metadata and live injection state for the workspace Leader Skill. */
  leaderSkillStatus(sessionId, agent) {
    const file = this.config.leaderSkillFile || ''
    let meta
    try {
      meta = { available: true, ...publicLeaderSkill(loadLeaderSkillFile(file)) }
    } catch (error) {
      meta = { available: false, file, error: normalizeError(error) }
    }
    const record = this.leaderSkills.get(sessionId)
    const loaded = Boolean(meta.available && record && record.agent === agent && record.name === meta.name)
    return {
      ...meta,
      loaded,
      loadedAt: loaded ? record.loadedAt : null,
      provider: loaded ? 'agent-dashboard' : null,
    }
  }

  /**
   * Detailed Agent Leader panel payload for one leader session.
   * Read-only: it resolves a cold leader so DSH projections are available, then
   * aggregates the durable log, context meter, preset composition, goal, team
   * tasks, background jobs, and subagent catalog without exposing raw secrets.
   */
  async collectConversation(rawSessionId) {
    const sessionId = this.validateSessionId(rawSessionId)
    let session = null
    try {
      const sessions = this.resolveService('sessions') || this.ctx.sessions
      session = sessions?.get?.(sessionId) || this.ctx.agents?.get?.(sessionId)?.session || null
    } catch {
      session = null
    }
    let events = []
    if (session && typeof session.snapshotEvents === 'function') {
      try { events = session.snapshotEvents() } catch { events = [] }
    }
    if (!events.length) {
      try {
        const query = this.resolveService('sessionQuery')
        const snapshot = await query?.readSession?.(sessionId)
        if (Array.isArray(snapshot?.events)) events = snapshot.events
      } catch {
        events = []
      }
    }
    const inherited = Number(session?.inheritedEventCount ?? 0)
    const readEvents = events.filter((event) => !Number.isFinite(event?.seq) || event.seq >= inherited)
    return {
      ok: true,
      protocol: BRIDGE_PROTOCOL,
      generatedAt: Date.now(),
      sessionId,
      rounds: buildConversationRounds(readEvents),
    }
  }

  async collectLeaderPanel(rawSessionId) {
    const sessionId = this.validateSessionId(rawSessionId)
    const warnings = []
    const controller = this.resolveService('sessionController') || this.ctx.sessionController
    if (!controller?.resolveAgent) throw new HttpError(503, 'sessionController 不可用')
    const resolved = await controller.resolveAgent(sessionId)
    if (!resolved || resolved.error || !resolved.agent) {
      throw new HttpError(404, resolved?.error?.message || '会话不存在或无法激活 Agent')
    }
    const agent = resolved.agent
    const session = agent.session
    const tracker = this.tracker.ensure(sessionId)
    this.seedTurn(tracker, agent)
    tracker.live = true
    if (tracker.status === 'cold') tracker.status = agent.status === 'running' ? 'running' : 'idle'

    let title = this.sessionTitle(sessionId) || ''
    const summary = this.summaries.find((item) => String(item.sessionId) === sessionId)
    if (!title && summary) title = titleFromSummary(summary)
    if (!title) {
      try {
        const query = this.resolveService('sessionQuery')
        if (query?.readTitle) {
          const titleDoc = await query.readTitle(sessionId)
          if (titleDoc?.title) title = titleDoc.title
        }
      } catch {
        // Title is cosmetic; a stable fallback follows.
      }
    }

    let events = []
    try {
      events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : []
    } catch (error) {
      warnings.push(`读取会话事件失败：${normalizeError(error)}`)
    }
    if (!events.length) {
      try {
        const query = this.resolveService('sessionQuery')
        const snapshot = await query?.readSession?.(sessionId)
        if (Array.isArray(snapshot?.events)) events = snapshot.events
      } catch (error) {
        warnings.push(`读取会话历史失败：${normalizeError(error)}`)
      }
    }
    const inherited = Number(session.inheritedEventCount ?? 0)
    const readEvents = events.filter((event) => !Number.isFinite(event?.seq) || event.seq >= inherited)
    const rounds = buildConversationRounds(readEvents)

    const usageTotals = {
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      reasoningTokens: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    }
    const turnMap = new Map()
    let turnsStarted = 0
    let turnsCompleted = 0
    let lastTurnReason = null
    let maxTurn = 0
    let toolCalls = 0
    let userMessages = 0
    let assistantMessages = 0
    const addUsage = (usage, turnNumber) => {
      if (!usage || typeof usage !== 'object') return
      const input = Number(usage.inputTokens) || 0
      const output = Number(usage.outputTokens) || 0
      const cacheRead = Number(usage.cacheReadTokens) || 0
      const cacheWrite = Number(usage.cacheWriteTokens) || 0
      const reasoning = Number(usage.reasoningTokens) || 0
      const total = Number(usage.totalTokens) || input + output
      const promptTokens = input + cacheRead + cacheWrite
      const completionTokens = output + reasoning
      usageTotals.inputTokens += input
      usageTotals.outputTokens += output
      usageTotals.cacheReadTokens += cacheRead
      usageTotals.cacheWriteTokens += cacheWrite
      usageTotals.reasoningTokens += reasoning
      usageTotals.promptTokens += promptTokens
      usageTotals.completionTokens += completionTokens
      usageTotals.totalTokens += total
      if (Number.isFinite(turnNumber)) {
        let row = turnMap.get(turnNumber)
        if (!row) {
          row = { turn: turnNumber, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, reasoningTokens: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, calls: 0 }
          turnMap.set(turnNumber, row)
        }
        row.inputTokens += input
        row.outputTokens += output
        row.cacheReadTokens += cacheRead
        row.cacheWriteTokens += cacheWrite
        row.reasoningTokens += reasoning
        row.promptTokens += promptTokens
        row.completionTokens += completionTokens
        row.totalTokens += total
        row.calls += 1
      }
    }
    for (const event of readEvents) {
      const type = event?.type
      const data = event?.data || {}
      if (type === 'turn/start') {
        turnsStarted += 1
        if (Number.isFinite(data.turn)) maxTurn = Math.max(maxTurn, data.turn)
      } else if (type === 'turn/end') {
        turnsCompleted += 1
        lastTurnReason = data.reason?.kind || lastTurnReason
        if (Number.isFinite(data.turn)) maxTurn = Math.max(maxTurn, data.turn)
      } else if (type === 'user/message') {
        const text = messageText(data).trimStart()
        if (!text.startsWith('<system-reminder>')) userMessages += 1
      } else if (type === 'tool/call') {
        toolCalls += 1
      } else if (type === 'assistant/message') {
        assistantMessages += 1
        addUsage(data.usage, Number.isFinite(data.turn) ? data.turn : null)
      }
    }
    const series = Array.from(turnMap.values()).sort((a, b) => a.turn - b.turn).slice(-24)
    if (maxTurn === 0) {
      try {
        const boundary = this.ctx.agents?.turnBoundaryOf?.(session)
        if (boundary && Number.isFinite(boundary.lastTurn)) maxTurn = boundary.lastTurn
      } catch {
        // Keep zero.
      }
    }

    let pressure = null
    let measurement = null
    const tokenMeter = this.resolveService('tokenMeter')
    if (tokenMeter?.contextPressure) {
      try {
        pressure = tokenMeter.contextPressure(session) || null
      } catch (error) {
        warnings.push(`读取上下文占用失败：${normalizeError(error)}`)
      }
    }
    if (tokenMeter?.measure) {
      try {
        measurement = tokenMeter.measure(session) || null
      } catch (error) {
        warnings.push(`估算上下文占用失败：${normalizeError(error)}`)
      }
    }
    let requestContext = null
    try {
      requestContext = typeof session.requestContext === 'function' ? session.requestContext() : null
    } catch {
      requestContext = null
    }
    const baseline = measurement?.baseline
    const latestUsage = baseline?.kind === 'usage' && baseline.usage ? {
      inputTokens: Number(baseline.usage.inputTokens) || 0,
      outputTokens: Number(baseline.usage.outputTokens) || 0,
      cacheReadTokens: Number(baseline.usage.cacheReadTokens) || 0,
      cacheWriteTokens: Number(baseline.usage.cacheWriteTokens) || 0,
      reasoningTokens: Number(baseline.usage.reasoningTokens) || 0,
      totalTokens: Number(baseline.usage.totalTokens) || (Number(baseline.usage.inputTokens) || 0) + (Number(baseline.usage.outputTokens) || 0),
    } : null
    const contextWindow = Number(pressure?.contextWindow) || Number(requestContext?.contextWindow) || null
    const pressureTokens = Number.isFinite(pressure?.pressureTokens) ? pressure.pressureTokens : null
    const projectedTokens = Number.isFinite(pressure?.projectedTokens) ? pressure.projectedTokens : null
    const measuredTokens = Number.isFinite(measurement?.totalTokens) ? measurement.totalTokens : null
    const usedTokens = pressureTokens ?? measuredTokens
    const ratio = contextWindow && usedTokens != null ? Math.max(0, usedTokens / contextWindow) : null
    const context = {
      source: pressureTokens != null ? 'projection' : measuredTokens != null ? 'estimate' : 'none',
      pressureTokens,
      projectedTokens,
      measuredTokens,
      usedTokens,
      contextWindow,
      remainingTokens: contextWindow && usedTokens != null ? Math.max(0, contextWindow - usedTokens) : null,
      ratio,
      measurement: measurement ? {
        totalTokens: measuredTokens,
        surfaceTokens: Number.isFinite(measurement.surfaceTokens) ? measurement.surfaceTokens : null,
        surfaceDeltaTokens: Number.isFinite(measurement.surfaceDeltaTokens) ? measurement.surfaceDeltaTokens : null,
        baselineKind: baseline?.kind || 'none',
        baselineTokens: Number.isFinite(baseline?.tokens) ? baseline.tokens : null,
        usage: latestUsage,
      } : null,
      latestUsage,
      aggregate: usageTotals,
    }

    const presetIdHint = session.header?.agentPreset || null
    let plugins
    try {
      plugins = await this.collectPlugins(agent, presetIdHint)
    } catch (error) {
      warnings.push(`读取会话插件失败：${normalizeError(error)}`)
      plugins = { presetId: presetIdHint, presetName: null, compositionId: null, items: [], count: 0 }
    }

    let goal = null
    const goals = this.resolveService('goals')
    if (goals?.get) {
      try {
        const view = goals.get(agent)
        if (view) {
          goal = {
            id: view.id || null,
            objective: view.objective || '',
            phase: view.phase || 'unknown',
            activation: view.activation || null,
            roundsStarted: Number(view.roundsStarted) || 0,
            maxGoalRounds: Number(view.maxGoalRounds) || 0,
            blockedReason: view.blockedReason?.message || null,
            createdAt: view.createdAt || null,
            updatedAt: view.updatedAt || null,
            revision: view.revision ?? null,
          }
        }
      } catch (error) {
        warnings.push(`读取目标失败：${normalizeError(error)}`)
      }
    }

    let tasks = { available: false, teamEnabled: null, items: [] }
    const agentTeams = this.resolveService('agentTeams')
    if (agentTeams) {
      tasks.available = true
      try {
        tasks.teamEnabled = typeof agentTeams.isEnabled === 'function' ? Boolean(agentTeams.isEnabled(agent)) : null
      } catch {
        tasks.teamEnabled = null
      }
      if (tasks.teamEnabled !== false) {
        try {
          const views = typeof agentTeams.listTasks === 'function' ? agentTeams.listTasks(agent) : []
          tasks.teamEnabled = true
          tasks.items = (Array.isArray(views) ? views : []).slice(0, 30).map((task) => ({
            id: task.id,
            subject: task.subject || '',
            description: task.description || '',
            status: task.status || 'pending',
            ownerId: task.ownerId || null,
            ownerName: task.ownerName || null,
            blockedBy: Array.isArray(task.blockedBy) ? task.blockedBy : [],
            writeScopes: Array.isArray(task.writeScopes) ? task.writeScopes : [],
            ready: Boolean(task.ready),
          }))
        } catch (error) {
          warnings.push(`读取团队任务失败：${normalizeError(error)}`)
          tasks.available = false
        }
      }
    }

    let jobList = { available: false, items: [] }
    const jobs = this.resolveService('jobs')
    if (jobs?.list) {
      jobList.available = true
      try {
        const views = jobs.list(sessionId) || []
        const activePriority = (job) => job.status === 'running' || job.status === 'stopping' ? 1 : 0
        const sortedJobs = (Array.isArray(views) ? views : []).slice().sort((left, right) => {
          const priority = activePriority(right) - activePriority(left)
          if (priority !== 0) return priority
          return (Number(right.startedAt) || 0) - (Number(left.startedAt) || 0)
        })
        jobList.items = sortedJobs.slice(0, 8).map((job) => ({
          id: job.id,
          kind: job.kind || '',
          label: job.label || '',
          status: job.status || 'running',
          progress: job.progress || null,
          detail: job.detail || null,
          exitCode: Number.isFinite(job.exitCode) ? job.exitCode : null,
          startedAt: job.startedAt || null,
          finishedAt: job.finishedAt || null,
        }))
      } catch (error) {
        warnings.push(`读取后台任务失败：${normalizeError(error)}`)
        jobList.available = false
      }
    }

    const leaderStatus = agent.status === 'running' ? 'running' : 'idle'
    const leaderNode = {
      id: sessionId,
      parentId: null,
      depth: 0,
      kind: 'leader',
      name: 'lead',
      label: title || `会话 ${sessionId.slice(-6)}`,
      mode: 'leader',
      activity: leaderStatus === 'running' ? 'running' : 'inactive',
      status: leaderStatus,
      declaredStatus: this.agentStatuses.get(sessionId) || null,
      live: true,
      hasChildren: false,
    }
    const childNodes = []
    let capacity = null
    const subagents = this.resolveService('subagents')
    if (subagents) {
      try {
        if (typeof subagents.capacityOf === 'function') capacity = subagents.capacityOf(agent) || null
      } catch {
        capacity = null
      }
      try {
        if (typeof subagents.listDescendants === 'function') {
          const timeout = withTimeout(8000)
          try {
            const entries = await subagents.listDescendants(sessionId, timeout.signal) || []
            for (const entry of entries) {
              if (!entry) continue
              if (entry.kind === 'diagnostic') {
                warnings.push(`子智能体目录不可用（${entry.id || '未知'}）：${entry.reason || 'unavailable'}`)
                continue
              }
              if (entry.kind !== 'child' && entry.id == null) continue
              const liveAgent = this.ctx.agents?.get?.(entry.id)
              const activity = entry.activity || (liveAgent?.status === 'running' ? 'running' : 'inactive')
              childNodes.push({
                id: String(entry.id),
                parentId: entry.parentId ? String(entry.parentId) : sessionId,
                depth: Number(entry.depth) > 0 ? Number(entry.depth) : 1,
                kind: 'subagent',
                name: entry.name || null,
                label: entry.name || entry.label || `子智能体 ${String(entry.id).slice(-6)}`,
                path: entry.path || null,
                mode: entry.mode || 'unknown',
                activity,
                status: liveAgent?.status || (activity === 'running' ? 'running' : 'inactive'),
                declaredStatus: this.agentStatuses.get(String(entry.id)) || null,
                live: Boolean(liveAgent),
                hasChildren: Boolean(entry.hasChildren),
              })
            }
          } finally {
            timeout.clear()
          }
        }
      } catch (error) {
        warnings.push(`读取子智能体失败：${normalizeError(error)}`)
      }
    }
    leaderNode.hasChildren = childNodes.some((node) => node.parentId === sessionId)

    const snapshot = this.buildSnapshot()
    const summaryRow = snapshot.sessions.find((item) => item.id === sessionId)
    const leader = {
      id: sessionId,
      title: title || summaryRow?.title || `未命名会话 · ${sessionId.slice(-6)}`,
      status: leaderStatus,
      running: leaderStatus === 'running',
      declaredStatus: this.agentStatuses.get(sessionId) || null,
      cwd: session.header?.cwd ?? summaryRow?.cwd ?? null,
      createdAt: session.header?.createdAt ?? null,
      updatedAt: summaryRow?.updatedAt ?? null,
      lastEventAt: tracker.lastEventAt ?? null,
      turn: maxTurn || tracker.turn || null,
      step: leaderStatus === 'running' ? tracker.step ?? null : tracker.step ?? null,
      currentTool: leaderStatus === 'running' ? tracker.currentTool ?? null : null,
      model: requestContext ? {
        provider: requestContext.provider || null,
        model: requestContext.model || null,
        contextWindow: Number(requestContext.contextWindow) || null,
      } : null,
      lastActivity: tracker.lastActivity ? {
        kind: tracker.lastActivity.kind,
        text: tracker.lastActivity.text,
        time: tracker.lastActivity.time,
      } : null,
      lastAssistantText: tracker.lastAssistantText ? clipText(tracker.lastAssistantText, 500) : null,
      lastError: tracker.lastError ? clipText(tracker.lastError, 300) : null,
    }

    return {
      ok: true,
      protocol: BRIDGE_PROTOCOL,
      generatedAt: Date.now(),
      sessionId,
      leader,
      graph: {
        nodes: [leaderNode, ...childNodes],
        capacity: capacity ? { running: Number(capacity.running) || 0, limit: Number(capacity.limit) || 0 } : null,
        warnings: warnings.filter((item) => item.startsWith('读取子智能体') || item.startsWith('子智能体目录')),
      },
      context,
      plugins,
      leaderSkill: this.leaderSkillStatus(sessionId, agent),
      turns: {
        current: maxTurn || null,
        started: turnsStarted,
        completed: turnsCompleted,
        lastReason: lastTurnReason,
        toolCalls,
        userMessages,
        assistantMessages,
        series,
      },
      goal,
      tasks,
      questions: this.publicQuestions().filter((question) => question.sessionId === sessionId),
      rounds,
      jobs: jobList,
      warnings,
    }
  }

  publish(force = false) {
    if (this.closed) return null
    const candidate = this.buildSnapshot()
    const fingerprint = JSON.stringify({
      counts: candidate.counts,
      sessions: candidate.sessions,
      events: candidate.events,
      questions: candidate.questions,
      error: candidate.error,
    })
    if (!force && fingerprint === this.lastFingerprint) return this.lastSnapshot
    this.lastFingerprint = fingerprint
    this.revision += 1
    candidate.revision = this.revision
    candidate.generatedAt = Date.now()
    this.lastSnapshot = candidate
    this.broadcastSnapshot(candidate)
    return candidate
  }

  writeSse(client, eventName, data) {
    const res = client?.res
    if (!res || res.writableEnded || res.destroyed) {
      this.sseClients.delete(client)
      return false
    }
    try {
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
      return true
    } catch {
      this.sseClients.delete(client)
      return false
    }
  }

  broadcastSnapshot(snapshot) {
    for (const client of Array.from(this.sseClients)) this.writeSse(client, 'snapshot', snapshot)
  }

  heartbeat() {
    for (const client of Array.from(this.sseClients)) {
      const res = client?.res
      if (!res || res.writableEnded || res.destroyed) {
        this.sseClients.delete(client)
        continue
      }
      try {
        res.write(`: ping ${Date.now()}\n\n`)
      } catch {
        this.sseClients.delete(client)
      }
    }
  }

  authorized(req) {
    let supplied = req.headers['x-bridge-token']
    if (!supplied) {
      const authorization = req.headers.authorization
      if (typeof authorization === 'string' && authorization.startsWith('Bearer ')) {
        supplied = authorization.slice(7)
      }
    }
    if (typeof supplied !== 'string' || !supplied) return false
    return safeEqual(supplied, this.token)
  }

  async start() {
    if (this.started || this.closed) return
    this.seedExistingAgents()
    await this.refreshSessions()
    const server = http.createServer((req, res) => {
      this.handleRequest(req, res).catch((error) => {
        if (!res.headersSent) sendJson(res, 500, { ok: false, error: normalizeError(error) })
        else {
          try {
            res.end()
          } catch {
            // The client already disconnected.
          }
        }
      })
    })
    this.server = server
    try {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          server.off('listening', onListening)
          reject(error)
        }
        const onListening = () => {
          server.off('error', onError)
          resolve()
        }
        server.once('error', onError)
        server.once('listening', onListening)
        server.listen(this.config.port, LOOPBACK_HOST)
      })
    } catch (error) {
      this.startError = normalizeError(error)
      this.server = null
      try {
        server.close()
      } catch {
        // Ignore close errors for a server that never listened.
      }
      throw error
    }
    const address = server.address()
    this.port = typeof address === 'object' && address ? address.port : this.config.port
    this.started = true
    this.startError = null
    this.writeDiscovery()
    this.refreshTimer = setInterval(() => {
      void this.refreshSessions()
    }, this.config.refreshMs || 2000)
    this.refreshTimer.unref?.()
    this.heartbeatTimer = setInterval(() => this.heartbeat(), 15000)
    this.heartbeatTimer.unref?.()
    this.schedulePublish(0)
  }

  discoveryPayload() {
    return {
      schema: 1,
      app: 'agent仪表盘',
      plugin: 'agent-bridge',
      version: this.version,
      protocol: BRIDGE_PROTOCOL,
      host: LOOPBACK_HOST,
      port: this.port,
      token: this.token,
      pid: process.pid,
      instanceId: this.instanceId,
      startedAt: this.startedAt,
      dshVersion: this.dshVersion,
    }
  }

  writeDiscovery() {
    const target = this.config.discoveryFile
    if (!target || this.port === null) return
    const directory = path.dirname(target)
    fs.mkdirSync(directory, { recursive: true })
    const temp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`
    fs.writeFileSync(temp, JSON.stringify(this.discoveryPayload(), null, 2), 'utf8')
    try {
      fs.renameSync(temp, target)
    } catch {
      try {
        fs.rmSync(target, { force: true })
        fs.renameSync(temp, target)
      } catch (error) {
        try {
          fs.rmSync(temp, { force: true })
        } catch {
          // Ignore temp cleanup failure; surface the original write failure.
        }
        throw error
      }
    }
  }

  removeDiscovery() {
    const target = this.config.discoveryFile
    if (!target) return
    try {
      const parsed = JSON.parse(fs.readFileSync(target, 'utf8'))
      if (parsed?.instanceId === this.instanceId) fs.rmSync(target, { force: true })
    } catch {
      // Missing or replaced discovery files belong to nobody we should remove.
    }
  }

  async handleRequest(req, res) {
    const url = new URL(req.url || '/', `http://${LOOPBACK_HOST}:${this.port || 0}`)
    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { ok: true, plugin: 'agent-bridge', version: this.version, protocol: BRIDGE_PROTOCOL })
      return
    }
    if (!url.pathname.startsWith('/api/')) {
      sendJson(res, 404, { ok: false, error: 'not found' })
      return
    }
    if (!this.authorized(req)) {
      sendJson(res, 401, { ok: false, error: 'unauthorized' })
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      if (!this.lastSnapshot) this.publish(true)
      sendJson(res, 200, this.lastSnapshot || this.buildSnapshot())
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/stream') {
      this.handleStream(req, res)
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/leader') {
      try {
        const data = await this.collectLeaderPanel(url.searchParams.get('session_id'))
        sendJson(res, 200, data)
      } catch (error) {
        sendJson(res, error instanceof HttpError ? error.status : 400, { ok: false, error: normalizeError(error) })
      }
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/conversation') {
      try {
        const data = await this.collectConversation(url.searchParams.get('session_id'))
        sendJson(res, 200, data)
      } catch (error) {
        sendJson(res, error instanceof HttpError ? error.status : 400, { ok: false, error: normalizeError(error) })
      }
      return
    }
    if (req.method === 'GET' && url.pathname === '/api/session-options') {
      try {
        const data = await this.collectSessionOptions()
        sendJson(res, 200, data)
      } catch (error) {
        sendJson(res, error instanceof HttpError ? error.status : 400, { ok: false, error: normalizeError(error) })
      }
      return
    }
    if (req.method === 'POST' && url.pathname === '/api/actions') {
      let body
      try {
        body = await readJsonBody(req, this.config.bodyLimitBytes || 65536)
      } catch (error) {
        sendJson(res, error instanceof HttpError ? error.status : 400, { ok: false, error: normalizeError(error) })
        return
      }
      try {
        const result = await this.performAction(body)
        sendJson(res, 200, result)
      } catch (error) {
        sendJson(res, error instanceof HttpError ? error.status : 400, { ok: false, error: normalizeError(error) })
      }
      return
    }
    sendJson(res, 405, { ok: false, error: 'method not allowed' })
  }

  handleStream(req, res) {
    if (!this.lastSnapshot) this.publish(true)
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    })
    res.write('retry: 1500\n\n')
    const client = { res }
    this.sseClients.add(client)
    if (this.lastSnapshot) this.writeSse(client, 'snapshot', this.lastSnapshot)
    const cleanup = () => {
      this.sseClients.delete(client)
      try {
        res.end()
      } catch {
        // Already closed.
      }
    }
    req.on('close', cleanup)
    res.on('close', () => this.sseClients.delete(client))
    res.on('error', () => this.sseClients.delete(client))
  }

  async performAction(body) {
    const action = typeof body?.action === 'string' ? body.action : ''
    const rawSessionId = typeof body?.session_id === 'string' ? body.session_id.trim() : ''
    const requireSessionId = () => {
      if (!rawSessionId) throw new HttpError(400, '缺少 session_id')
      if (!/^[A-Za-z0-9._:-]{1,160}$/.test(rawSessionId)) throw new HttpError(400, 'session_id 格式不合法')
      return rawSessionId
    }

    if (action === 'answer_question') {
      const questionId = typeof body.question_id === 'string' ? body.question_id.trim() : ''
      if (!questionId) throw new HttpError(400, '缺少 question_id')
      try {
        const result = await this.answerQuestion(questionId, body.answers)
        this.schedulePublish(0)
        return { ok: true, action, ...result }
      } catch (error) {
        throw new HttpError(409, normalizeError(error))
      }
    }

    if (action === 'prompt') {
      const sessionId = requireSessionId()
      const text = body.text
      if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, '指令内容不能为空')
      if (text.length > MAX_PROMPT_CHARS) throw new HttpError(400, `指令内容不能超过 ${MAX_PROMPT_CHARS} 个字符`)
      const mode = body.mode === undefined ? 'queue' : body.mode
      if (mode !== 'queue' && mode !== 'steer') throw new HttpError(400, 'mode 必须是 queue 或 steer')
      const timeout = withTimeout(this.config.actionTimeoutMs || DEFAULT_ACTION_TIMEOUT_MS)
      try {
        const result = await this.ctx.sessionController.prompt({
          requestId: crypto.randomUUID(),
          sessionId,
          mode,
          content: [{ type: 'text', text }],
        }, timeout.signal)
        this.scheduleRefresh(120)
        this.schedulePublish(220)
        return { ok: true, action, sessionId, mode, accepted: result?.accepted !== false }
      } finally {
        timeout.clear()
      }
    }

    if (action === 'command') {
      const sessionId = requireSessionId()
      const text = body.text
      if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, '指令内容不能为空')
      if (text.length > MAX_PROMPT_CHARS) throw new HttpError(400, `指令内容不能超过 ${MAX_PROMPT_CHARS} 个字符`)
      const line = text.trim()
      if (!line.startsWith('/')) throw new HttpError(400, '斜杠指令必须以 / 开头')
      const resolved = await this.ctx.sessionController.resolveAgent(sessionId)
      if (!resolved || resolved.error) {
        throw new HttpError(404, resolved?.error?.message || '会话不存在或无法激活 Agent')
      }
      if (!resolved.agent) throw new HttpError(404, '会话不存在或无法激活 Agent')
      const commands = this.resolveService('commands') || this.ctx.commands
      if (!commands?.execute) throw new HttpError(503, 'commands 服务不可用')
      const timeout = withTimeout(this.config.actionTimeoutMs || DEFAULT_ACTION_TIMEOUT_MS)
      try {
        const execution = await commands.execute(resolved.agent, line, [], timeout.signal)
        if (!execution) throw new HttpError(400, `未知指令：${line.split(/\s+/)[0]}`)
        this.scheduleRefresh(120)
        this.schedulePublish(200)
        return {
          ok: true,
          action,
          sessionId,
          result: execution.result,
          commandId: execution.commandId ? String(execution.commandId) : null,
        }
      } finally {
        timeout.clear()
      }
    }

    if (action === 'cancel') {
      const sessionId = requireSessionId()
      const result = await this.ctx.sessionController.cancel({ sessionId })
      this.scheduleRefresh(90)
      this.schedulePublish(140)
      return { ok: true, action, sessionId, accepted: result?.accepted !== false }
    }

    if (action === 'create_session') {
      const controller = this.resolveService('sessionController') || this.ctx.sessionController
      if (!controller?.create) throw new HttpError(503, 'sessionController 不可用')
      const workspaceId = typeof body.workspace_id === 'string' ? body.workspace_id.trim() : ''
      const agentPreset = typeof body.agent_preset === 'string' ? body.agent_preset.trim() : ''
      const request = {}
      if (workspaceId) {
        const registry = this.resolveService('workspaceRegistry') || this.ctx.workspaceRegistry
        if (!registry?.get) throw new HttpError(503, 'workspaceRegistry 不可用')
        const workspace = registry.get(workspaceId)
        if (!workspace) throw new HttpError(400, `工作区不存在：${workspaceId}`)
        if (typeof workspace.status === 'function') {
          let status = 'unknown'
          try { status = await workspace.status() } catch {}
          if (status === 'missing-dir') throw new HttpError(400, `工作区目录不存在：${workspace.path || workspaceId}`)
        }
        request.workspaceId = workspaceId
      }
      if (agentPreset) {
        const presets = this.resolveService('agentPresets') || this.ctx.agentPresets
        if (!presets?.resolve) throw new HttpError(503, 'agentPresets 不可用')
        let preset
        try {
          preset = await presets.resolve(agentPreset)
        } catch (error) {
          throw new HttpError(400, `模式不存在或不可用：${normalizeError(error)}`)
        }
        if (!preset || preset.broken) throw new HttpError(400, `模式不可用：${preset?.broken || agentPreset}`)
        request.agentPreset = agentPreset
      }
      const created = await controller.create(request)
      if (!created?.sessionId) throw new HttpError(500, 'DSH 未返回新会话 ID')
      this.scheduleRefresh(80)
      this.schedulePublish(160)
      return {
        ok: true,
        action,
        sessionId: String(created.sessionId),
        agentPreset: created.agentPreset ?? null,
        workspaceId: workspaceId || null,
      }
    }

    if (action === 'load_leader_skill') {
      const sessionId = requireSessionId()
      const controller = this.resolveService('sessionController') || this.ctx.sessionController
      if (!controller?.resolveAgent) throw new HttpError(503, 'sessionController 不可用')
      let resolved
      try {
        resolved = await controller.resolveAgent(sessionId)
      } catch (error) {
        throw new HttpError(400, `无法解析会话：${normalizeError(error)}`)
      }
      if (!resolved || resolved.error || !resolved.agent) {
        throw new HttpError(404, resolved?.error?.message || '会话不存在或无法激活 Agent')
      }
      const agent = resolved.agent
      let teamEnabled = null
      const agentTeams = this.resolveService('agentTeams') || this.ctx.agentTeams
      if (typeof agentTeams?.setEnabled === 'function') {
        try {
          const alreadyEnabled = typeof agentTeams.isEnabled === 'function' ? Boolean(agentTeams.isEnabled(agent)) : false
          if (!alreadyEnabled) await agentTeams.setEnabled(agent, true)
          teamEnabled = true
        } catch {
          teamEnabled = false
        }
      }
      const skill = loadLeaderSkillFile(this.config.leaderSkillFile)
      const skills = this.getAgentService(agent, 'skills')
      if (!skills || typeof skills.register !== 'function') {
        throw new HttpError(503, '当前会话不支持动态装载 Skill（skills 服务不可用）')
      }
      const previous = this.leaderSkills.get(sessionId)
      if (previous?.agent === agent) {
        try { previous.dispose?.() } catch {}
        this.leaderSkills.delete(sessionId)
      }
      let dispose
      try {
        dispose = skills.register({
          name: skill.name,
          description: skill.description,
          ...(skill.whenToUse ? { whenToUse: skill.whenToUse } : {}),
          content: skill.content,
          source: 'runtime',
          provider: 'agent-dashboard',
          path: skill.file,
          resourceBase: { kind: 'directory', path: skill.dir },
          metadata: { loaded_by: 'agent-dashboard', loaded_at: new Date().toISOString() },
          invocation: { modelInvocable: true, userInvocable: true },
        })
      } catch (error) {
        throw new HttpError(400, `动态注册 Leader Skill 失败：${normalizeError(error)}`)
      }
      const record = {
        agent,
        name: skill.name,
        dispose: typeof dispose === 'function' ? dispose : () => {},
        loadedAt: Date.now(),
        file: skill.file,
      }
      this.leaderSkills.set(sessionId, record)
      const mode = agent.status === 'running' ? 'steer' : 'queue'
      const text = `/${skill.name}\n已通过 agent仪表盘 装载 Leader Skill。请按该 skill 主持当前任务：先对齐用户需求，再规划、分派、协调与验收。`
      const timeout = withTimeout(this.config.actionTimeoutMs || DEFAULT_ACTION_TIMEOUT_MS)
      try {
        const result = await controller.prompt({
          requestId: crypto.randomUUID(),
          sessionId,
          mode,
          content: [{ type: 'text', text }],
        }, timeout.signal)
        this.scheduleRefresh(120)
        this.schedulePublish(220)
        return {
          ok: true,
          action,
          sessionId,
          accepted: result?.accepted !== false,
          mode,
          teamEnabled,
          skill: publicLeaderSkill(skill),
          loadedAt: record.loadedAt,
          leaderSkill: this.leaderSkillStatus(sessionId, agent),
          message: '已装载 Leader Skill，并注入当前会话。',
        }
      } catch (error) {
        throw new HttpError(400, `Leader Skill 已注册到当前会话，但注入消息失败：${normalizeError(error)}`)
      } finally {
        timeout.clear()
      }
    }

    throw new HttpError(400, '不支持的 action')
  }

  async close() {
    if (this.closed) return
    this.closed = true
    for (const record of this.leaderSkills.values()) {
      try { record.dispose?.() } catch {}
    }
    this.leaderSkills.clear()
    try { this.questionBridge?.dispose?.() } catch {}
    this.questionBridge = null
    this.agentStatuses.clear()
    clearTimeout(this.refreshTimer)
    clearTimeout(this.publishTimer)
    clearTimeout(this.heartbeatTimer)
    this.refreshTimer = null
    this.publishTimer = null
    this.heartbeatTimer = null
    for (const client of Array.from(this.sseClients)) {
      try {
        client.res.end()
      } catch {
        // Already closed.
      }
    }
    this.sseClients.clear()
    const server = this.server
    this.server = null
    this.started = false
    if (server) {
      await new Promise((resolve) => {
        let done = false
        const finish = () => {
          if (done) return
          done = true
          resolve()
        }
        try {
          server.close(finish)
        } catch {
          finish()
        }
        server.closeAllConnections?.()
        const timer = setTimeout(finish, 1500)
        timer.unref?.()
      })
    }
    this.removeDiscovery()
  }
}
