/**
 * Idle-time automatic context compaction.
 *
 * DSH's `compaction` engine is agent-scoped (each preset mounts its own
 * compaction-basic instance), while the idle policy belongs to a session's
 * Agent. This module watches ordinary top-level Agents for running → idle
 * transitions. Top-level Agents compact once when usage crosses the configured
 * ratio; subagents compact once after every completed task round that leaves
 * them idle, regardless of ratio.
 */

const DEFAULT_THRESHOLD_RATIO = 0.6
const DEFAULT_IDLE_DELAY_MS = 700
const MIN_IDLE_DELAY_MS = 100
const MAX_IDLE_DELAY_MS = 30000

function clampInteger(value, min, max, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(number)))
}

/**
 * Resolve auto-compaction settings from the unified plugin config.
 * @param {Record<string, any>} [input]
 */
export function resolveAutoCompactConfig(input = {}) {
  const rawThreshold = Number(input.autoCompactThreshold ?? DEFAULT_THRESHOLD_RATIO)
  const autoCompactThreshold = Number.isFinite(rawThreshold) && rawThreshold > 0 && rawThreshold <= 1
    ? rawThreshold
    : DEFAULT_THRESHOLD_RATIO
  return {
    autoCompactEnabled: input.autoCompactEnabled !== false,
    autoCompactThreshold,
    autoCompactDelayMs: clampInteger(
      input.autoCompactDelayMs,
      MIN_IDLE_DELAY_MS,
      MAX_IDLE_DELAY_MS,
      DEFAULT_IDLE_DELAY_MS,
    ),
  }
}

function agentId(agent) {
  return agent?.id === undefined || agent?.id === null ? '' : String(agent.id)
}

function sessionOrigin(agent) {
  return agent?.session?.header?.origin
}

function isCandidateAgent(agent) {
  const origin = sessionOrigin(agent)
  // 普通顶层会话（含 rewind）与子智能体都参与；side 会话仍不自动整理。
  return Boolean(agent?.session) && origin !== 'side'
}

function isSubagentAgent(agent) {
  const header = agent?.session?.header
  if (!header) return false
  if (header.origin === 'subagent') return true
  if (header.origin !== undefined) return false
  return Boolean(header.parentSession) || Number(agent?.options?.subagentDepth) > 0
}

function readService(agent, hostCtx, name) {
  try {
    const agentCtx = agent?.ctx
    const scoped = typeof agentCtx?.get === 'function' ? agentCtx.get(name) : agentCtx?.[name]
    if (scoped !== undefined) return scoped
  } catch {
    // Fall back to the host context.
  }
  try {
    return typeof hostCtx?.get === 'function' ? hostCtx.get(name) : hostCtx?.[name]
  } catch {
    return undefined
  }
}

function readContextUsage(agent, hostCtx) {
  const meter = readService(agent, hostCtx, 'tokenMeter')
  if (!meter) return null
  let pressure = null
  if (typeof meter.contextPressure === 'function') {
    try {
      pressure = meter.contextPressure(agent.session) || null
    } catch {
      pressure = null
    }
  }
  let contextWindow = Number(pressure?.contextWindow)
  if (!(contextWindow > 0) && typeof agent.session?.requestContext === 'function') {
    try {
      contextWindow = Number(agent.session.requestContext()?.contextWindow)
    } catch {
      contextWindow = 0
    }
  }
  let usedTokens = Number.isFinite(pressure?.pressureTokens) ? Number(pressure.pressureTokens) : null
  let source = usedTokens === null ? null : 'projection'
  if (usedTokens === null && typeof meter.measure === 'function') {
    try {
      const measurement = meter.measure(agent.session)
      if (Number.isFinite(measurement?.totalTokens)) {
        usedTokens = Number(measurement.totalTokens)
        source = 'estimate'
      }
    } catch {
      // No usable measurement.
    }
  }
  if (!(contextWindow > 0) || usedTokens === null) return null
  return {
    ratio: Math.max(0, usedTokens / contextWindow),
    usedTokens,
    contextWindow,
    source,
  }
}

function combineSignals(pluginSignal) {
  const controller = new AbortController()
  const abort = () => {
    if (!controller.signal.aborted) controller.abort(pluginSignal.reason)
  }
  if (pluginSignal.aborted) abort()
  else pluginSignal.addEventListener('abort', abort, { once: true })
  return {
    signal: controller.signal,
    dispose: () => pluginSignal.removeEventListener('abort', abort),
  }
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Create the idle auto-compactor state machine without wiring runtime events.
 * Exported separately so tests and callers can invoke `checkAgent()` directly.
 * @param {any} ctx
 * @param {Record<string, any>} [rawConfig]
 */
export function createIdleAutoCompactor(ctx, rawConfig = {}) {
  const options = resolveAutoCompactConfig(rawConfig)
  const timers = new Map()
  const attempts = new Map()
  const inFlight = new Set()
  const missingBackendWarned = new Set()
  const shutdown = new AbortController()
  let stopped = false

  const logInfo = (message) => {
    try { ctx.logger?.info?.(message) } catch {}
  }
  const logWarn = (message) => {
    try { ctx.logger?.warn?.(message) } catch {}
  }
  const lookupAgent = (agent) => {
    const id = agentId(agent)
    try {
      return (id && ctx.agents?.get?.(id)) || agent
    } catch {
      return agent
    }
  }
  const clearTimer = (id) => {
    const timer = timers.get(id)
    if (timer) clearTimeout(timer)
    timers.delete(id)
  }

  /**
   * Check one Agent now. Safe to call when running, busy, or without history.
   * @param {any} agent
   */
  async function checkAgent(agent) {
    if (stopped || !options.autoCompactEnabled) return null
    if (!agent || !isCandidateAgent(agent)) return null
    if (agent.status !== 'idle') return null
    const id = agentId(agent)
    if (!id || inFlight.has(id)) return null

    const subagent = isSubagentAgent(agent)
    const usage = readContextUsage(agent, ctx)
    // 子智能体完成职责包后每轮固定整理一次，不受 60% 阈值限制；普通会话仍按阈值。
    if (!subagent && (!usage || usage.ratio <= options.autoCompactThreshold)) return null
    const seq = Number(agent.session?.seq)
    const seqKey = Number.isFinite(seq) ? seq : null
    const previous = attempts.get(id)
    if (previous?.agent === agent && previous.seq === seqKey) return null

    const compaction = readService(agent, ctx, 'compaction')
    if (typeof compaction?.compactNow !== 'function') {
      if (!missingBackendWarned.has(id)) {
        missingBackendWarned.add(id)
        logWarn(`[auto-compact] ${id}: 当前会话没有可用的 compaction 服务，跳过空闲自动压缩`)
      }
      return null
    }

    // Record the attempt before awaiting so duplicate idle notifications at
    // the same log position cannot start a second compaction.
    attempts.set(id, { agent, seq: seqKey })
    inFlight.add(id)
    const merged = combineSignals(shutdown.signal)
    const percent = usage ? (usage.ratio * 100).toFixed(1) : null
    const thresholdPercent = (options.autoCompactThreshold * 100).toFixed(0)
    if (subagent) {
      logInfo(`[auto-compact] ${id}: 子智能体完成既定任务并空闲${percent === null ? '' : `（当前上下文 ${percent}%）`}，执行一次自动压缩`)
    } else {
      logInfo(`[auto-compact] ${id}: 空闲时上下文 ${percent}% 超过 ${thresholdPercent}%，执行一次自动压缩`)
    }
    try {
      const result = await compaction.compactNow(agent, merged.signal)
      const postSeq = Number(agent.session?.seq)
      attempts.set(id, {
        agent,
        seq: Number.isFinite(postSeq) ? postSeq : seqKey,
      })
      if (result) {
        logInfo(
          `[auto-compact] ${id}: 已压缩 ${result.shadowedSeqs?.length ?? 0} 条历史`
          + `（约 ${result.shadowedTokenCount ?? 0} tokens）`,
        )
      } else {
        logInfo(`[auto-compact] ${id}: 当前没有可安全压缩的历史，保持原样`)
      }
      return result
    } catch (error) {
      if (!merged.signal.aborted) {
        logWarn(`[auto-compact] ${id}: 空闲自动压缩失败：${errorMessage(error)}`)
      }
      return null
    } finally {
      merged.dispose()
      inFlight.delete(id)
    }
  }

  /**
   * Schedule one delayed check for an Agent. Repeated idle notifications for
   * the same Agent coalesce into the latest timer.
   * @param {any} agent
   * @param {number} [delayMs]
   */
  function schedule(agent, delayMs = options.autoCompactDelayMs) {
    if (stopped || !options.autoCompactEnabled) return
    const id = agentId(agent)
    if (!id || !isCandidateAgent(agent)) return
    clearTimer(id)
    const timer = setTimeout(() => {
      timers.delete(id)
      if (stopped) return
      const current = lookupAgent(agent)
      void checkAgent(current).catch((error) => {
        logWarn(`[auto-compact] ${id}: 检查会话失败：${errorMessage(error)}`)
      })
    }, Math.max(MIN_IDLE_DELAY_MS, Number(delayMs) || options.autoCompactDelayMs))
    timer.unref?.()
    timers.set(id, timer)
  }

  function onStatus(payload) {
    try {
      const agent = payload?.agent
      const id = agentId(agent)
      if (!id) return
      if (payload?.status === 'idle') {
        schedule(agent)
      } else {
        clearTimer(id)
      }
    } catch (error) {
      logWarn(`[auto-compact] 处理状态事件失败：${errorMessage(error)}`)
    }
  }

  function onCreated(payload) {
    try {
      const agent = payload?.agent
      if (agent?.status === 'idle') schedule(agent)
    } catch (error) {
      logWarn(`[auto-compact] 处理创建事件失败：${errorMessage(error)}`)
    }
  }

  function onDisposed(payload) {
    try {
      const id = agentId(payload?.agent)
      if (!id) return
      clearTimer(id)
      attempts.delete(id)
      missingBackendWarned.delete(id)
    } catch {}
  }

  function scanExisting() {
    if (stopped || !options.autoCompactEnabled) return
    let agents = []
    try {
      agents = ctx.agents?.list?.() ?? []
    } catch {
      agents = []
    }
    let index = 0
    for (const agent of agents) {
      if (agent?.status !== 'idle' || !isCandidateAgent(agent)) continue
      // Stagger startup checks so a reload does not summarize many sessions at once.
      schedule(agent, options.autoCompactDelayMs + index * 750)
      index += 1
    }
  }

  function dispose() {
    if (stopped) return
    stopped = true
    for (const id of Array.from(timers.keys())) clearTimer(id)
    shutdown.abort(new Error('auto-compact disposed'))
    attempts.clear()
    inFlight.clear()
  }

  return {
    options,
    checkAgent,
    schedule,
    onStatus,
    onCreated,
    onDisposed,
    scanExisting,
    dispose,
  }
}

/**
 * Wire idle auto-compaction into the Host plugin lifecycle.
 * @param {any} ctx
 * @param {Record<string, any>} [config]
 */
export function installIdleAutoCompactor(ctx, config = {}) {
  const compactor = createIdleAutoCompactor(ctx, config)
  if (!compactor.options.autoCompactEnabled) return compactor
  ctx.on('agent/status', (payload) => compactor.onStatus(payload))
  ctx.on('agent/created', (payload) => compactor.onCreated(payload))
  ctx.on('agent/disposed', (payload) => compactor.onDisposed(payload))
  const cleanup = () => compactor.dispose()
  if (typeof ctx.effect === 'function') ctx.effect(() => cleanup, 'local-agent:auto-compact')
  else if (typeof ctx.on === 'function') ctx.on('dispose', cleanup)
  compactor.scanExisting()
  return compactor
}
