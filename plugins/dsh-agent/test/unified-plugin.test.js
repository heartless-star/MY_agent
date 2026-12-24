import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply, inject, name, resolveConfig } from '../index.js'

function waitFor(predicate, timeoutMs = 3000) {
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

test('unified plugin wires memory tools, guidance, skill provider, and live bridge together', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-agent-unified-'))
  const discoveryFile = path.join(dir, 'dsh-bridge.json')
  const skillsDir = path.join(dir, 'skills')
  fs.mkdirSync(skillsDir, { recursive: true })
  const tools = new Map()
  const sections = []
  const handlers = new Map()
  let provider
  const ctx = {
    tools: {
      register(tool) {
        tools.set(tool.name, tool)
        return () => tools.delete(tool.name)
      },
    },
    systemPrompt: {
      section(section) {
        sections.push(section)
        return () => {}
      },
    },
    skills: {
      registerProvider(create) {
        provider = create({
          signal: new AbortController().signal,
          invalidate() {},
        })
        return () => {}
      },
    },
    agents: {
      list: () => [],
      get: () => undefined,
    },
    sessionController: {
      async list() {
        return { items: [] }
      },
      async resolveAgent() {
        return { error: new Error('session not found') }
      },
    },
    get(key) {
      return this[key]
    },
    on(event, callback) {
      const list = handlers.get(event) || []
      list.push(callback)
      handlers.set(event, list)
      return () => {}
    },
    logger: { warn() {} },
  }
  t.after(async () => {
    for (const callback of handlers.get('dispose') || []) {
      try { callback() } catch {}
    }
    await waitFor(() => !fs.existsSync(discoveryFile)).catch(() => {})
    fs.rmSync(dir, { recursive: true, force: true })
  })

  assert.equal(name, 'local-agent')
  assert.deepEqual(inject, ['tools', 'systemPrompt', 'skills', 'agents', 'sessionController'])
  const defaults = resolveConfig({})
  assert.equal(path.isAbsolute(defaults.dbPath), true)
  assert.equal(defaults.dbPath.endsWith(path.join('memory', 'project-memory.sqlite3')), true)
  assert.equal(defaults.skillsDir.endsWith(path.join('memory', 'skills')), true)
  assert.equal(defaults.discoveryFile.endsWith(path.join('memory', 'dsh-bridge.json')), true)
  assert.equal(defaults.leaderSkillFile.endsWith(path.join('skills', 'leader', 'SKILL.md')), true)
  assert.equal(defaults.workerSkillFile.endsWith(path.join('skills', 'worker', 'SKILL.md')), true)
  assert.equal(defaults.providerName, 'project-memory')
  assert.equal(defaults.maxEvents, 80)
  assert.equal(defaults.autoCompactEnabled, true)
  assert.equal(defaults.autoCompactThreshold, 0.6)
  assert.equal(defaults.autoCompactDelayMs, 700)

  apply(ctx, {
    dbPath: path.join(dir, 'memory.sqlite3'),
    skillsDir,
    discoveryFile,
    leaderSkillFile: path.join(dir, 'leader', 'SKILL.md'),
    workerSkillFile: path.join(dir, 'worker', 'SKILL.md'),
    port: 0,
    refreshMs: 60000,
    maxEvents: 20,
    bodyLimitBytes: 4096,
  })

  assert.deepEqual([...tools.keys()].sort(), [
    'memory_get',
    'memory_load_skill',
    'memory_publish_skill',
    'memory_save',
    'memory_search',
    'memory_stats',
    'preference_delete',
    'preference_list',
    'preference_save',
    'report_agent_status',
  ])
  assert.equal(sections.length, 2)
  assert.equal(sections[0].name, 'project-memory:guidance')
  assert.equal(sections[1].name, 'local-agent:status-guidance')
  assert.equal(provider?.name, 'project-memory')
  assert.equal(handlers.get('session/event')?.length, 1)
  assert.equal(handlers.get('user-questions/request')?.length, 1)
  assert.equal(handlers.get('agent/created')?.length, 3)
  assert.equal(handlers.get('agent/disposed')?.length, 3)
  assert.equal(handlers.get('agent/status')?.length, 2)
  assert.equal(handlers.get('dispose')?.length, 4)

  const discovery = await waitFor(() => {
    if (!fs.existsSync(discoveryFile)) return null
    return JSON.parse(fs.readFileSync(discoveryFile, 'utf8'))
  })
  assert.equal(discovery.plugin, 'agent-bridge')
  assert.equal(discovery.version, '1.5.0')
  const health = await (await fetch(`http://127.0.0.1:${discovery.port}/health`)).json()
  assert.equal(health.ok, true)
  assert.equal(health.plugin, 'agent-bridge')
  assert.equal(health.version, '1.5.0')
  const unauthorized = await fetch(`http://127.0.0.1:${discovery.port}/api/state`)
  assert.equal(unauthorized.status, 401)
  const stateResponse = await fetch(`http://127.0.0.1:${discovery.port}/api/state`, {
    headers: { Authorization: `Bearer ${discovery.token}` },
  })
  assert.equal(stateResponse.status, 200)
  const state = await stateResponse.json()
  assert.equal(state.ok, true)
  assert.equal(state.counts.total, 0)
  assert.equal(state.bridge.name, 'agent-bridge')
  assert.equal(state.bridge.version, '1.5.0')

  for (const callback of handlers.get('dispose') || []) callback()
  await waitFor(() => !fs.existsSync(discoveryFile))
})
