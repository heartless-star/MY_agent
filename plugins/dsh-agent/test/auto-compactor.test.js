import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createIdleAutoCompactor,
  installIdleAutoCompactor,
  resolveAutoCompactConfig,
} from '../lib/auto-compactor.js'

function waitFor(predicate, timeoutMs = 2500) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const tick = () => {
      try {
        const value = predicate()
        if (value) {
          resolve(value)
          return
        }
      } catch {
        // Keep polling until timeout.
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error('等待条件超时'))
        return
      }
      setTimeout(tick, 15)
    }
    tick()
  })
}

function createHarness({
  ratio = 0.75,
  origin = undefined,
  withCompaction = true,
  deferredCompaction = false,
} = {}) {
  let currentRatio = ratio
  let seq = 100
  const calls = []
  const logs = { info: [], warn: [] }
  let releaseCompaction
  const compaction = {
    compactNow(agent, signal) {
      calls.push({ agent, signal })
      if (deferredCompaction) {
        return new Promise((resolve) => {
          releaseCompaction = () => {
            seq += 4
            resolve({
              compactionId: 'compact-test',
              shadowedSeqs: [1, 2],
              shadowedTokenCount: 321,
            })
          }
        })
      }
      seq += 4
      return Promise.resolve({
        compactionId: 'compact-test',
        shadowedSeqs: [1, 2],
        shadowedTokenCount: 321,
      })
    },
  }
  const tokenMeter = {
    contextPressure: () => ({
      pressureTokens: currentRatio * 1000,
      contextWindow: 1000,
    }),
  }
  const agent = {
    id: 'session-test',
    status: 'idle',
    session: {
      id: 'session-test',
      header: origin ? { origin } : {},
      get seq() { return seq },
      requestContext: () => ({ contextWindow: 1000 }),
    },
    ctx: {
      get(name) {
        if (name === 'tokenMeter') return tokenMeter
        if (name === 'compaction' && withCompaction) return compaction
        return undefined
      },
    },
  }
  const ctx = {
    agents: {
      get: (id) => (id === agent.id ? agent : undefined),
      list: () => [agent],
    },
    get(name) {
      return name === 'tokenMeter' ? tokenMeter : undefined
    },
    logger: {
      info(message) { logs.info.push(message) },
      warn(message) { logs.warn.push(message) },
    },
  }
  return {
    agent,
    ctx,
    calls,
    logs,
    setRatio(value) { currentRatio = value },
    advanceSeq(value) { seq += value },
    releaseCompaction() { releaseCompaction?.() },
  }
}

test('resolves auto-compaction config with 60% / 700ms defaults and safe bounds', () => {
  assert.deepEqual(resolveAutoCompactConfig({}), {
    autoCompactEnabled: true,
    autoCompactThreshold: 0.6,
    autoCompactDelayMs: 700,
  })
  assert.equal(resolveAutoCompactConfig({ autoCompactEnabled: false }).autoCompactEnabled, false)
  assert.equal(resolveAutoCompactConfig({ autoCompactThreshold: 0.42 }).autoCompactThreshold, 0.42)
  assert.equal(resolveAutoCompactConfig({ autoCompactThreshold: 3 }).autoCompactThreshold, 0.6)
  assert.equal(resolveAutoCompactConfig({ autoCompactDelayMs: 5 }).autoCompactDelayMs, 100)
  assert.equal(resolveAutoCompactConfig({ autoCompactDelayMs: 99999 }).autoCompactDelayMs, 30000)
})

test('compacts only above threshold at idle and once per log position', async () => {
  const h = createHarness({ ratio: 0.6 })
  const compactor = createIdleAutoCompactor(h.ctx, { autoCompactDelayMs: 100 })

  // Exactly 60% does not exceed the threshold.
  assert.equal(await compactor.checkAgent(h.agent), null)
  assert.equal(h.calls.length, 0)

  h.setRatio(0.61)
  const first = await compactor.checkAgent(h.agent)
  assert.equal(first.shadowedTokenCount, 321)
  assert.equal(h.calls.length, 1)
  assert.equal(h.calls[0].signal.aborted, false)
  assert.match(h.logs.info[0], /61\.0%.*60%.*自动压缩/)

  // Same idle position: no second compaction.
  assert.equal(await compactor.checkAgent(h.agent), null)
  assert.equal(h.calls.length, 1)

  // Running is never compacted.
  h.advanceSeq(3)
  h.setRatio(0.9)
  h.agent.status = 'running'
  assert.equal(await compactor.checkAgent(h.agent), null)
  assert.equal(h.calls.length, 1)

  // A later idle opportunity with new history may compact once again.
  h.agent.status = 'idle'
  await compactor.checkAgent(h.agent)
  assert.equal(h.calls.length, 2)

  // Below threshold after the next turn does nothing.
  h.advanceSeq(3)
  h.setRatio(0.3)
  await compactor.checkAgent(h.agent)
  assert.equal(h.calls.length, 2)
  compactor.dispose()
})

test('compacts a subagent once after each completed task round, even below 60%', async () => {
  const h = createHarness({ ratio: 0.2, origin: 'subagent' })
  const compactor = createIdleAutoCompactor(h.ctx, { autoCompactDelayMs: 100 })

  const first = await compactor.checkAgent(h.agent)
  assert.equal(first.shadowedTokenCount, 321)
  assert.equal(h.calls.length, 1)
  assert.match(h.logs.info[0], /子智能体完成既定任务并空闲.*20\.0%.*自动压缩/)

  // Repeated idle notifications at the same completed-task position do not compact again.
  assert.equal(await compactor.checkAgent(h.agent), null)
  assert.equal(h.calls.length, 1)

  // The next task round advances the log position and earns one more compaction.
  h.advanceSeq(3)
  await compactor.checkAgent(h.agent)
  assert.equal(h.calls.length, 2)
  compactor.dispose()
})

test('skips side sessions and degrades cleanly without a compaction backend', async () => {
  {
    const h = createHarness({ ratio: 0.9, origin: 'side' })
    const compactor = createIdleAutoCompactor(h.ctx, { autoCompactDelayMs: 100 })
    assert.equal(await compactor.checkAgent(h.agent), null)
    assert.equal(h.calls.length, 0)
    compactor.dispose()
  }

  const h = createHarness({ ratio: 0.9, withCompaction: false })
  const compactor = createIdleAutoCompactor(h.ctx, { autoCompactDelayMs: 100 })
  assert.equal(await compactor.checkAgent(h.agent), null)
  assert.equal(await compactor.checkAgent(h.agent), null)
  assert.equal(h.logs.warn.length, 1)
  assert.match(h.logs.warn[0], /compaction/)
  compactor.dispose()
})

test('wires idle events, coalesces in-flight checks, and aborts on plugin dispose', async () => {
  const h = createHarness({ ratio: 0.8, deferredCompaction: true })
  h.agent.status = 'running'
  const handlers = new Map()
  const cleanups = []
  const ctx = {
    ...h.ctx,
    on(event, listener) { handlers.set(event, listener) },
    effect(factory) { cleanups.push(factory()) },
  }
  const compactor = installIdleAutoCompactor(ctx, { autoCompactDelayMs: 100 })
  assert.equal(typeof handlers.get('agent/status'), 'function')
  assert.equal(typeof handlers.get('agent/created'), 'function')
  assert.equal(typeof handlers.get('agent/disposed'), 'function')
  assert.equal(cleanups.length, 1)

  // Running → idle schedules a check; duplicate idle events coalesce.
  h.agent.status = 'idle'
  handlers.get('agent/status')({ agent: h.agent, status: 'idle' })
  handlers.get('agent/status')({ agent: h.agent, status: 'idle' })
  await waitFor(() => h.calls.length === 1)
  assert.equal(await compactor.checkAgent(h.agent), null)
  assert.equal(h.calls.length, 1)
  assert.equal(h.calls[0].signal.aborted, false)

  // Disposing aborts an in-flight automatic compaction.
  compactor.dispose()
  assert.equal(h.calls[0].signal.aborted, true)
  h.releaseCompaction()
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(cleanups.length, 1)
})

test('dispose cancels a pending idle timer before it compacts', async () => {
  const h = createHarness({ ratio: 0.9 })
  const compactor = createIdleAutoCompactor(h.ctx, { autoCompactDelayMs: 150 })
  compactor.schedule(h.agent, 150)
  compactor.dispose()
  await new Promise((resolve) => setTimeout(resolve, 250))
  assert.equal(h.calls.length, 0)
})
