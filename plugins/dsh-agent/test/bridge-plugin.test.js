import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { apply, inject, name, resolveConfig } from '../lib/bridge/plugin.js'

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
      setTimeout(tick, 25)
    }
    tick()
  })
}

function getJson(port, pathname, token) {
  return new Promise((resolve, reject) => {
    const req = http.get({
      host: '127.0.0.1',
      port,
      path: pathname,
      headers: { Authorization: `Bearer ${token}` },
    }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
        } catch (error) {
          reject(error)
        }
      })
    })
    req.on('error', reject)
  })
}

test('exports Host-only bridge identity and validated config', () => {
  assert.equal(name, 'agent-bridge')
  assert.deepEqual(inject, ['agents', 'sessionController'])
  const config = resolveConfig({
    port: -5,
    refreshMs: 1,
    maxEvents: 99999,
    bodyLimitBytes: 10,
    discoveryFile: 'relative/dsh-bridge.json',
  })
  assert.equal(config.port, 0)
  assert.equal(config.refreshMs, 500)
  assert.equal(config.maxEvents, 500)
  assert.equal(config.bodyLimitBytes, 1024)
  assert.equal(path.isAbsolute(config.discoveryFile), true)
  assert.equal(config.discoveryFile.endsWith(path.join('relative', 'dsh-bridge.json')), true)
  assert.equal(path.isAbsolute(config.leaderSkillFile), true)
  assert.equal(config.leaderSkillFile.endsWith(path.join('skills', 'leader', 'SKILL.md')), true)
  const custom = resolveConfig({ leaderSkillFile: 'relative/leader/SKILL.md' })
  assert.equal(path.isAbsolute(custom.leaderSkillFile), true)
  assert.equal(custom.leaderSkillFile.endsWith(path.join('relative', 'leader', 'SKILL.md')), true)
})

test('apply wires runtime events, starts HTTP/SSE bridge, and disposes cleanly', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-agent-bridge-plugin-'))
  const discoveryFile = path.join(directory, 'dsh-bridge.json')
  const handlers = new Map()
  let disposed = false
  const summaries = [{ sessionId: 'session-alpha', updatedAt: 1000, running: true, agentAvailable: true, cwd: 'D:\\Project' }]
  const agent = { id: 'session-alpha', status: 'running', session: { header: { cwd: 'D:\\Project' } } }
  const ctx = {
    agents: { list: () => [agent], get: (id) => (id === 'session-alpha' ? agent : undefined) },
    sessionController: {
      async list() { return { items: summaries } },
      async prompt() { return { accepted: true } },
      cancel() { return { accepted: true } },
      async create() { return { sessionId: 'session-new' } },
      async resolveAgent() { return { agent } },
    },
    get(key) { return this[key] },
    on(event, listener) { handlers.set(event, listener) },
    logger: { warn() {} },
  }
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))

  apply(ctx, {
    port: 0,
    discoveryFile,
    refreshMs: 60000,
    maxEvents: 20,
    bodyLimitBytes: 4096,
  })

  const discovery = await waitFor(() => {
    if (!fs.existsSync(discoveryFile)) return null
    return JSON.parse(fs.readFileSync(discoveryFile, 'utf8'))
  })
  assert.equal(discovery.plugin, 'agent-bridge')
  assert.equal(typeof discovery.port, 'number')
  for (const event of [
    'session/event',
    'agent/status',
    'agent/created',
    'agent/disposed',
    'agent/error',
    'workspace/session-archived',
    'workspace/session-unarchiving',
    'api-session/added',
    'api-session/removed',
    'api-session/activity',
    'dispose',
  ]) {
    assert.equal(typeof handlers.get(event), 'function', `${event} listener should be registered`)
  }

  handlers.get('session/event')({ id: 'session-alpha' }, {
    type: 'tool/call',
    seq: 1,
    time: Date.now(),
    data: { callId: 'call-1', name: 'pwsh', arguments: '{"command":"Get-Date"}' },
  })
  const snapshot = await waitForSnapshot(discovery.port, discovery.token, (value) => value?.sessions?.[0]?.currentTool === 'pwsh')
  assert.equal(snapshot.counts.running, 1)
  assert.match(snapshot.events[0].text, /pwsh/)

  handlers.get('dispose')()
  disposed = true
  await waitFor(() => !fs.existsSync(discoveryFile))
  assert.equal(disposed, true)
})

async function waitForSnapshot(port, token, predicate, timeoutMs = 2500) {
  const started = Date.now()
  let lastError = null
  while (Date.now() - started < timeoutMs) {
    try {
      const snapshot = await getJson(port, '/api/state', token)
      if (predicate(snapshot)) return snapshot
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
  throw lastError || new Error('等待桥接快照超时')
}
