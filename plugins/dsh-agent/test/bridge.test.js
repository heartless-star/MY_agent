import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { AgentBridge, buildConversationRounds } from '../lib/bridge/bridge.js'

function createHarness() {
  const summaries = [
    { sessionId: 'session-alpha', updatedAt: 1000, running: true, agentAvailable: true, blank: false, cwd: 'D:\\Project' },
    { sessionId: 'session-beta', updatedAt: 900, running: false, agentAvailable: false, blank: false, cwd: 'D:\\Project' },
  ]
  const sessionEvents = [
    { type: 'turn/start', seq: 0, time: 1, data: { turn: 1 } },
    { type: 'user/message', seq: 1, time: 2, data: { content: [{ type: 'text', text: '请继续' }] } },
    { type: 'assistant/message', seq: 2, time: 3, data: { turn: 1, message: { content: [{ type: 'text', text: '已完成' }] }, usage: { inputTokens: 40000, outputTokens: 1500, cacheReadTokens: 30000, reasoningTokens: 500 } } },
    { type: 'turn/end', seq: 3, time: 4, data: { turn: 1, reason: { kind: 'completed' } } },
    { type: 'turn/start', seq: 4, time: 5, data: { turn: 2 } },
    { type: 'tool/call', seq: 5, time: 6, data: { turn: 2, callId: 'c1', name: 'pwsh', arguments: '{}' } },
  ]
  const sessionObject = {
    id: 'session-alpha',
    header: { cwd: 'D:\\Project', createdAt: 10, agentPreset: 'unrestricted' },
    inheritedEventCount: 0,
    snapshotEvents: () => sessionEvents,
    requestContext: () => ({ provider: 'deepseek', model: 'deepseek-chat', contextWindow: 128000 }),
  }
  const calls = { prompts: [], cancels: [], commands: [], creates: 0, createRequests: [], skills: [], skillDisposes: 0 }
  const skillsService = {
    register(skill) {
      calls.skills.push(skill)
      return () => { calls.skillDisposes += 1 }
    },
  }
  const agentCtx = {
    name: 'agent-ctx',
    get(name) {
      return name === 'skills' ? skillsService : undefined
    },
  }
  const agents = new Map([
    ['session-alpha', { id: 'session-alpha', status: 'running', ctx: agentCtx, session: sessionObject }],
  ])
  const ctx = {
    agents: {
      list: () => Array.from(agents.values()),
      get: (id) => agents.get(id),
    },
    sessionController: {
      async list() {
        return { items: summaries.map((item) => ({ ...item })) }
      },
      async prompt(request, signal) {
        calls.prompts.push({ request, aborted: signal?.aborted === true })
        return { accepted: true }
      },
      cancel(request) {
        calls.cancels.push(request)
        return { accepted: true }
      },
      async create(request) {
        calls.creates += 1
        calls.createRequests.push(request)
        summaries.push({ sessionId: 'session-new', updatedAt: 1100, running: false, agentAvailable: true, blank: true, cwd: 'D:\\Project' })
        agents.set('session-new', { id: 'session-new', status: 'idle', session: { header: { cwd: 'D:\\Project' } } })
        return { sessionId: 'session-new', agentPreset: 'default' }
      },
      async resolveAgent(id) {
        const agent = agents.get(id)
        if (!agent) return { error: new Error('会话不存在') }
        return { agent }
      },
    },
    sessionQuery: {
      async readTitleSnapshots(ids) {
        return ids.map((sessionId) => ({
          sessionId,
          status: 'fulfilled',
          value: { session: { id: sessionId }, title: { title: sessionId === 'session-alpha' ? 'Alpha 正在运行' : 'Beta 已完成' } },
        }))
      },
    },
    commands: {
      async execute(agent, line, attachments, signal) {
        calls.commands.push({ agentId: agent.id, line, attachments, aborted: signal?.aborted === true })
        return { commandId: 'cmd-1', result: { kind: 'success', text: '已压缩上下文' } }
      },
    },
    tokenMeter: {
      contextPressure: () => ({ pressureTokens: 42000, projectedTokens: 43000, contextWindow: 128000 }),
      measure: () => ({
        totalTokens: 43000,
        surfaceTokens: 43000,
        surfaceDeltaTokens: 1000,
        baseline: {
          kind: 'usage',
          tokens: 42000,
          usage: { inputTokens: 40000, outputTokens: 1500, cacheReadTokens: 30000, reasoningTokens: 500 },
        },
      }),
    },
    goals: {
      get: () => ({ id: 'goal-1', objective: '完成 Agent Leader 面板', phase: 'active', activation: 'armed', roundsStarted: 2, maxGoalRounds: 5, revision: 3, createdAt: 10, updatedAt: 20 }),
    },
    agentTeams: {
      isEnabled: () => true,
      listTasks: () => [{ id: 'task-1', subject: '实现画布', description: '展示智能体关系', status: 'in_progress', ownerId: 'session-alpha', ownerName: 'lead', blockedBy: [], writeScopes: ['memory-studio/web'], ready: true }],
    },
    jobs: {
      list: () => [{ id: 'bash-1', kind: 'bash', label: 'npm test', status: 'running', progress: '1/3', detail: null, startedAt: 100 }],
    },
    subagents: {
      capacityOf: () => ({ running: 1, limit: 4 }),
      listDescendants: async () => [{ kind: 'child', id: 'session-sub-1', parentId: 'session-alpha', depth: 1, activity: 'running', mode: 'continuable', name: 'explore', label: 'Explore code', hasChildren: false, path: 'explore' }],
    },
    agentPresets: {
      composedPreset: () => 'unrestricted',
      inspectCompositions: () => [{ id: 'unrestricted', modules: [{ moduleName: '@deepseek-ai/dsh-tool-pwsh' }, { moduleName: '@deepseek-ai/dsh-api-session-controller' }], leakedServices: [] }],
      async list() {
        return [
          { id: 'unrestricted', name: 'Unrestricted', description: '完整权限模式', order: 0, broken: null },
          { id: 'custom-review', name: '自定义评审模式', description: '用户自定义模式', order: 1, broken: null },
        ]
      },
      async resolve(id) {
        if (id === undefined) return { id: 'unrestricted', name: 'Unrestricted' }
        if (id === 'unrestricted' || id === 'custom-review') return { id, name: id === 'unrestricted' ? 'Unrestricted' : '自定义评审模式' }
        throw new Error(`unknown preset ${id}`)
      },
    },
    workspaceRegistry: {
      list: () => [{ id: 'ws-main', title: '主工作区', path: 'D:\\Work', status: async () => 'ok' }],
      get: (id) => id === 'ws-main'
        ? { id: 'ws-main', title: '主工作区', path: 'D:\\Work', status: async () => 'ok' }
        : undefined,
      archivedSessionIds: [],
    },
    get(name) { return this[name] },
    logger: { warn() {} },
  }
  return { ctx, calls, summaries, agents }
}

function request(port, method, pathname, { token, body } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body)
    const headers = {}
    if (token) headers.Authorization = `Bearer ${token}`
    if (data !== null) {
      headers['Content-Type'] = 'application/json'
      headers['Content-Length'] = Buffer.byteLength(data)
    }
    const req = http.request({ host: '127.0.0.1', port, path: pathname, method, headers }, (res) => {
      const chunks = []
      res.on('data', (chunk) => chunks.push(chunk))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        let json = null
        try { json = JSON.parse(text) } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json })
      })
    })
    req.on('error', reject)
    if (data !== null) req.write(data)
    req.end()
  })
}

function openSse(port, token) {
  return new Promise((resolve, reject) => {
    const req = http.get({
      host: '127.0.0.1',
      port,
      path: '/api/stream',
      headers: { Authorization: `Bearer ${token}` },
    }, (res) => {
      res.setEncoding('utf8')
      let buffer = ''
      const frames = []
      const waiters = []
      const pump = () => {
        let index
        while ((index = buffer.indexOf('\n\n')) !== -1) {
          const raw = buffer.slice(0, index)
          buffer = buffer.slice(index + 2)
          if (!raw || raw.startsWith(':')) continue
          let event = 'message'
          let data = ''
          for (const line of raw.split('\n')) {
            if (line.startsWith('event: ')) event = line.slice(7)
            else if (line.startsWith('data: ')) data += line.slice(6)
          }
          let parsed = null
          try { parsed = JSON.parse(data) } catch {}
          if (event === 'message' && data === '') continue
          const frame = { event, data: parsed }
          if (waiters.length) waiters.shift()(frame)
          else frames.push(frame)
        }
      }
      res.on('data', (chunk) => {
        buffer += chunk
        pump()
      })
      const next = () => {
        if (frames.length) return Promise.resolve(frames.shift())
        return new Promise((resolveFrame, rejectFrame) => {
          const timer = setTimeout(() => rejectFrame(new Error('等待 SSE 事件超时')), 3000)
          waiters.push((frame) => {
            clearTimeout(timer)
            resolveFrame(frame)
          })
        })
      }
      resolve({ req, res, next, close: () => { try { req.destroy() } catch {} } })
    })
    req.on('error', reject)
  })
}

test('serves authenticated state, pushes SSE snapshots, and dispatches allow-listed actions', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-agent-bridge-'))
  const discoveryFile = path.join(directory, 'dsh-bridge.json')
  const { ctx, calls } = createHarness()
  const config = {
    port: 0,
    discoveryFile,
    refreshMs: 60000,
    maxEvents: 20,
    bodyLimitBytes: 4096,
    refreshTimeoutMs: 2000,
    actionTimeoutMs: 2000,
  }
  const bridge = new AgentBridge(ctx, config, {
    version: '0.1.0',
    dshVersion: '0.3.0-rc.5',
    token: 'test-token',
  })
  t.after(async () => {
    await bridge.close()
    fs.rmSync(directory, { recursive: true, force: true })
  })

  await bridge.start()
  const port = bridge.port
  assert.equal(typeof port, 'number')
  assert.ok(port > 0)

  const discovery = JSON.parse(fs.readFileSync(discoveryFile, 'utf8'))
  assert.equal(discovery.host, '127.0.0.1')
  assert.equal(discovery.port, port)
  assert.equal(discovery.token, 'test-token')
  assert.equal(discovery.plugin, 'agent-bridge')

  const health = await request(port, 'GET', '/health')
  assert.equal(health.status, 200)
  assert.equal(health.json.ok, true)
  assert.equal(health.json.plugin, 'agent-bridge')

  const unauthorized = await request(port, 'GET', '/api/state')
  assert.equal(unauthorized.status, 401)
  const wrongToken = await request(port, 'GET', '/api/state', { token: 'wrong' })
  assert.equal(wrongToken.status, 401)

  const state = await request(port, 'GET', '/api/state', { token: 'test-token' })
  assert.equal(state.status, 200)
  assert.equal(state.json.ok, true)
  assert.equal(state.json.dsh.version, '0.3.0-rc.5')
  assert.equal(state.json.counts.total, 2)
  assert.equal(state.json.counts.running, 1)
  assert.equal(state.json.sessions[0].id, 'session-alpha')
  assert.equal(state.json.sessions[0].title, 'Alpha 正在运行')
  assert.equal(state.json.sessions[0].status, 'running')
  assert.equal(state.json.sessions[1].status, 'cold')

  const options = await request(port, 'GET', '/api/session-options', { token: 'test-token' })
  assert.equal(options.status, 200)
  assert.equal(options.json.ok, true)
  assert.deepEqual(options.json.workspaces, [{ id: 'ws-main', title: '主工作区', path: 'D:\\Work', status: 'ok' }])
  assert.deepEqual(options.json.presets.map((preset) => preset.id), ['unrestricted', 'custom-review'])
  assert.equal(options.json.defaultWorkspaceId, 'ws-main')
  assert.equal(options.json.defaultPresetId, 'unrestricted')
  assert.equal((await request(port, 'GET', '/api/session-options')).status, 401)

  const leader = await request(port, 'GET', '/api/leader?session_id=session-alpha', { token: 'test-token' })
  assert.equal(leader.status, 200)
  assert.equal(leader.json.ok, true)
  assert.equal(leader.json.leader.id, 'session-alpha')
  assert.equal(leader.json.leader.title, 'Alpha 正在运行')
  assert.equal(leader.json.leader.turn, 2)
  assert.equal(leader.json.leader.model.model, 'deepseek-chat')
  assert.equal(leader.json.graph.nodes.length, 2)
  assert.equal(leader.json.graph.nodes[1].id, 'session-sub-1')
  assert.equal(leader.json.graph.nodes[1].parentId, 'session-alpha')
  assert.deepEqual(leader.json.graph.capacity, { running: 1, limit: 4 })
  assert.equal(leader.json.context.contextWindow, 128000)
  assert.equal(leader.json.context.pressureTokens, 42000)
  assert.ok(leader.json.context.ratio > 0.32 && leader.json.context.ratio < 0.34)
  assert.equal(leader.json.context.latestUsage.inputTokens, 40000)
  assert.equal(leader.json.context.aggregate.totalTokens, 41500)
  assert.equal(leader.json.turns.current, 2)
  assert.equal(leader.json.turns.started, 2)
  assert.equal(leader.json.turns.completed, 1)
  assert.equal(leader.json.turns.toolCalls, 1)
  assert.equal(leader.json.turns.series.length, 1)
  assert.equal(leader.json.turns.series[0].turn, 1)
  assert.equal(leader.json.plugins.presetId, 'unrestricted')
  assert.equal(leader.json.plugins.presetName, 'Unrestricted')
  assert.equal(leader.json.plugins.count, 2)
  assert.ok(leader.json.plugins.items.some((item) => item.name === 'dsh-tool-pwsh'))
  assert.equal(leader.json.goal.objective, '完成 Agent Leader 面板')
  assert.equal(leader.json.goal.maxGoalRounds, 5)
  assert.equal(leader.json.tasks.items[0].subject, '实现画布')
  assert.equal(leader.json.tasks.teamEnabled, true)
  assert.equal(leader.json.jobs.items[0].label, 'npm test')

  const leaderMissing = await request(port, 'GET', '/api/leader', { token: 'test-token' })
  assert.equal(leaderMissing.status, 400)
  const leaderUnknown = await request(port, 'GET', '/api/leader?session_id=session-missing', { token: 'test-token' })
  assert.equal(leaderUnknown.status, 404)
  const leaderUnauthorized = await request(port, 'GET', '/api/leader?session_id=session-alpha')
  assert.equal(leaderUnauthorized.status, 401)

  const stream = await openSse(port, 'test-token')
  t.after(() => stream.close())
  const first = await stream.next()
  assert.equal(first.event, 'snapshot')
  assert.equal(first.data.sessions[0].id, 'session-alpha')

  bridge.onSessionEvent(
    { id: 'session-alpha' },
    { type: 'tool/call', seq: 1, time: Date.now(), data: { callId: 'call-1', name: 'pwsh', arguments: '{"command":"Get-Date"}' } },
  )
  const second = await stream.next()
  assert.equal(second.event, 'snapshot')
  assert.ok(second.data.revision > first.data.revision)
  assert.equal(second.data.sessions[0].currentTool, 'pwsh')
  assert.match(second.data.events[0].text, /pwsh/)

  const prompt = await request(port, 'POST', '/api/actions', {
    token: 'test-token',
    body: { action: 'prompt', session_id: 'session-alpha', text: '继续完成任务', mode: 'steer' },
  })
  assert.equal(prompt.status, 200)
  assert.equal(prompt.json.ok, true)
  assert.equal(prompt.json.accepted, true)
  assert.equal(calls.prompts.length, 1)
  assert.equal(calls.prompts[0].request.mode, 'steer')
  assert.equal(calls.prompts[0].request.sessionId, 'session-alpha')
  assert.equal(calls.prompts[0].request.content[0].text, '继续完成任务')
  assert.equal(typeof calls.prompts[0].request.requestId, 'string')

  const command = await request(port, 'POST', '/api/actions', {
    token: 'test-token',
    body: { action: 'command', session_id: 'session-alpha', text: '/compact' },
  })
  assert.equal(command.status, 200)
  assert.equal(command.json.ok, true)
  assert.equal(command.json.result.text, '已压缩上下文')
  assert.equal(calls.commands[0].line, '/compact')
  assert.equal(calls.commands[0].agentId, 'session-alpha')

  const cancel = await request(port, 'POST', '/api/actions', {
    token: 'test-token',
    body: { action: 'cancel', session_id: 'session-alpha' },
  })
  assert.equal(cancel.status, 200)
  assert.equal(cancel.json.accepted, true)
  assert.equal(calls.cancels[0].sessionId, 'session-alpha')

  const created = await request(port, 'POST', '/api/actions', {
    token: 'test-token',
    body: { action: 'create_session' },
  })
  assert.equal(created.status, 200)
  assert.equal(created.json.sessionId, 'session-new')
  assert.equal(calls.creates, 1)
  assert.deepEqual(calls.createRequests[0], {})

  const createdSelected = await request(port, 'POST', '/api/actions', {
    token: 'test-token',
    body: { action: 'create_session', workspace_id: 'ws-main', agent_preset: 'custom-review' },
  })
  assert.equal(createdSelected.status, 200)
  assert.equal(createdSelected.json.workspaceId, 'ws-main')
  assert.equal(createdSelected.json.agentPreset, 'default')
  assert.equal(calls.creates, 2)
  assert.deepEqual(calls.createRequests[1], { workspaceId: 'ws-main', agentPreset: 'custom-review' })
  const missingWorkspace = await request(port, 'POST', '/api/actions', {
    token: 'test-token',
    body: { action: 'create_session', workspace_id: 'ws-missing' },
  })
  assert.equal(missingWorkspace.status, 400)
  assert.match(missingWorkspace.json.error, /工作区不存在/)
  const missingPreset = await request(port, 'POST', '/api/actions', {
    token: 'test-token',
    body: { action: 'create_session', workspace_id: 'ws-main', agent_preset: 'no-such-mode' },
  })
  assert.equal(missingPreset.status, 400)
  assert.match(missingPreset.json.error, /模式不存在或不可用/)

  const invalid = await request(port, 'POST', '/api/actions', {
    token: 'test-token',
    body: { action: 'shell', command: 'whoami' },
  })
  assert.equal(invalid.status, 400)
  assert.match(invalid.json.error, /不支持/)

  const noSession = await request(port, 'POST', '/api/actions', {
    token: 'test-token',
    body: { action: 'prompt', text: 'hi' },
  })
  assert.equal(noSession.status, 400)
  assert.match(noSession.json.error, /session_id/)

  const unknownCommand = await request(port, 'POST', '/api/actions', {
    token: 'test-token',
    body: { action: 'command', session_id: 'session-missing', text: '/compact' },
  })
  assert.equal(unknownCommand.status, 404)

  const unauthorizedAction = await request(port, 'POST', '/api/actions', {
    body: { action: 'cancel', session_id: 'session-alpha' },
  })
  assert.equal(unauthorizedAction.status, 401)

  const tooBig = await request(port, 'POST', '/api/actions', {
    token: 'test-token',
    body: JSON.stringify({ action: 'prompt', text: 'x'.repeat(5000) }),
  })
  assert.equal(tooBig.status, 413)
})

test('hides subagent, side, blank, and archived sessions and their events from the dashboard snapshot', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-agent-bridge-hide-subagents-'))
  const discoveryFile = path.join(directory, 'dsh-bridge.json')
  const { ctx, summaries, agents } = createHarness()
  summaries.push({
    sessionId: 'session-sub-hidden',
    updatedAt: 3000,
    running: true,
    agentAvailable: true,
    blank: false,
    cwd: 'D:\\Project',
    origin: 'subagent',
    parentSessionId: 'session-alpha',
  })
  agents.set('session-sub-hidden', {
    id: 'session-sub-hidden',
    status: 'running',
    session: { header: { cwd: 'D:\\Project', origin: 'subagent', parentSessionId: 'session-alpha' } },
    ctx: { get() { return undefined } },
  })
  summaries.push({
    sessionId: 'session-side-hidden',
    updatedAt: 3100,
    running: false,
    agentAvailable: true,
    blank: false,
    cwd: 'D:\\Project',
    origin: 'side',
    parentSessionId: 'session-alpha',
  })
  summaries.push({
    sessionId: 'session-blank-hidden',
    updatedAt: 3200,
    running: false,
    agentAvailable: true,
    blank: true,
    cwd: 'D:\\Project',
  })
  summaries.push({
    sessionId: 'session-archived-hidden',
    updatedAt: 3300,
    running: false,
    agentAvailable: true,
    blank: false,
    cwd: 'D:\\Project',
  })
  agents.set('session-archived-hidden', {
    id: 'session-archived-hidden',
    status: 'idle',
    session: { header: { cwd: 'D:\\Project' } },
    ctx: { get() { return undefined } },
  })
  ctx.workspaceRegistry.archivedSessionIds.push('session-archived-hidden')
  const bridge = new AgentBridge(ctx, {
    port: 0,
    discoveryFile,
    refreshMs: 60000,
    maxEvents: 20,
    bodyLimitBytes: 4096,
    refreshTimeoutMs: 2000,
    actionTimeoutMs: 2000,
  }, { version: '1.0.1', dshVersion: '0.3.0-rc.5', token: 'hide-token' })
  t.after(async () => {
    await bridge.close()
    fs.rmSync(directory, { recursive: true, force: true })
  })
  await bridge.start()

  const state = await request(bridge.port, 'GET', '/api/state', { token: 'hide-token' })
  assert.equal(state.status, 200)
  assert.equal(state.json.counts.total, 2)
  assert.equal(state.json.counts.running, 1)
  assert.equal(state.json.sessions.some((session) => session.id === 'session-sub-hidden'), false)
  assert.equal(state.json.sessions.some((session) => session.id === 'session-side-hidden'), false)
  assert.equal(state.json.sessions.some((session) => session.id === 'session-blank-hidden'), false)
  assert.equal(state.json.sessions.some((session) => session.id === 'session-archived-hidden'), false)
  assert.equal(state.json.sessions.some((session) => session.id === 'session-alpha'), true)

  bridge.onSessionEvent(
    { id: 'session-sub-hidden' },
    { type: 'tool/call', seq: 1, time: Date.now(), data: { callId: 'hidden-1', name: 'pwsh', arguments: '{}' } },
  )
  assert.equal(bridge.buildSnapshot().events.some((event) => event.sessionId === 'session-sub-hidden'), false)
  bridge.onSessionEvent(
    { id: 'session-alpha' },
    { type: 'tool/call', seq: 2, time: Date.now(), data: { callId: 'visible-1', name: 'pwsh', arguments: '{}' } },
  )
  const snapshot = bridge.buildSnapshot()
  assert.equal(snapshot.events.some((event) => event.sessionId === 'session-alpha'), true)
  assert.equal(snapshot.events.some((event) => event.sessionId === 'session-sub-hidden'), false)

  // DSH 归档/恢复后归档集合即时变化：快照必须立即跟随，而不是等下一次会话列表轮询。
  ctx.workspaceRegistry.archivedSessionIds.push('session-beta')
  bridge.onSessionEvent(
    { id: 'session-beta' },
    { type: 'tool/call', seq: 3, time: Date.now(), data: { callId: 'archived-1', name: 'pwsh', arguments: '{}' } },
  )
  const archivedSnapshot = bridge.buildSnapshot()
  assert.equal(archivedSnapshot.counts.total, 1)
  assert.equal(archivedSnapshot.sessions.some((session) => session.id === 'session-beta'), false)
  assert.equal(archivedSnapshot.events.some((event) => event.sessionId === 'session-beta'), false)
  const betaIndex = ctx.workspaceRegistry.archivedSessionIds.indexOf('session-beta')
  if (betaIndex !== -1) ctx.workspaceRegistry.archivedSessionIds.splice(betaIndex, 1)
  const restoredSnapshot = bridge.buildSnapshot()
  assert.equal(restoredSnapshot.counts.total, 2)
  assert.equal(restoredSnapshot.sessions.some((session) => session.id === 'session-beta'), true)
})

test('cleans up discovery file and falls back to a structured error for failed refresh', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-agent-bridge-'))
  const discoveryFile = path.join(directory, 'dsh-bridge.json')
  const { ctx } = createHarness()
  ctx.sessionController.list = async () => { throw new Error('persistence offline') }
  const config = {
    port: 0,
    discoveryFile,
    refreshMs: 60000,
    maxEvents: 10,
    bodyLimitBytes: 2048,
    refreshTimeoutMs: 1000,
    actionTimeoutMs: 1000,
  }
  const bridge = new AgentBridge(ctx, config, { token: 'second-token' })
  t.after(async () => {
    await bridge.close()
    fs.rmSync(directory, { recursive: true, force: true })
  })
  await bridge.start()
  const state = await request(bridge.port, 'GET', '/api/state', { token: 'second-token' })
  assert.equal(state.status, 200)
  assert.match(state.json.error, /persistence offline/)
  // Persisted list failed, but the live agent registry is still a valid fallback.
  assert.equal(state.json.counts.total, 1)
  assert.equal(state.json.sessions[0].id, 'session-alpha')
  assert.ok(fs.existsSync(discoveryFile))
  await bridge.close()
  assert.equal(fs.existsSync(discoveryFile), false)
})

test('exposes bridged questions, accepts dashboard answers, and publishes declared agent status', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-agent-bridge-questions-'))
  const discoveryFile = path.join(directory, 'dsh-bridge.json')
  const { ctx } = createHarness()
  const answered = []
  const bridge = new AgentBridge(ctx, {
    port: 0,
    discoveryFile,
    refreshMs: 60000,
    maxEvents: 20,
    bodyLimitBytes: 4096,
    refreshTimeoutMs: 2000,
    actionTimeoutMs: 2000,
  }, { version: '1.3.1', dshVersion: '0.3.0-rc.5', token: 'questions-token' })
  const questionBridge = {
    publicQuestions: () => [{
      id: 'question-1',
      sessionId: 'session-alpha',
      callId: null,
      state: 'pending',
      timed: false,
      createdAt: 100,
      questions: [{ id: 'q1', question: '继续吗？', options: [{ label: '继续' }, { label: '取消' }] }],
    }],
    answerQuestion: async (id, answers) => {
      answered.push({ id, answers })
      return { questionId: id, state: 'answered', accepted: true }
    },
    onAgentDisposed() {},
    dispose() {},
  }
  bridge.setQuestionBridge(questionBridge)
  t.after(async () => {
    await bridge.close()
    fs.rmSync(directory, { recursive: true, force: true })
  })
  await bridge.start()

  const status = bridge.reportAgentStatus(
    { id: 'session-alpha', session: { id: 'session-alpha' } },
    { status: '正在验证提问桥接', phase: 'testing', detail: '检查真实提问流程' },
  )
  assert.equal(status.sessionId, 'session-alpha')
  await new Promise((resolve) => setTimeout(resolve, 40))
  const state = await request(bridge.port, 'GET', '/api/state', { token: 'questions-token' })
  assert.equal(state.status, 200)
  assert.equal(state.json.questions.length, 1)
  assert.equal(state.json.questions[0].sessionTitle, 'Alpha 正在运行')
  const alpha = state.json.sessions.find((session) => session.id === 'session-alpha')
  assert.equal(alpha.declaredStatus.status, '正在验证提问桥接')
  assert.equal(alpha.declaredStatus.phase, 'testing')
  assert.equal(alpha.declaredStatus.detail, '检查真实提问流程')

  const answeredResponse = await request(bridge.port, 'POST', '/api/actions', {
    token: 'questions-token',
    body: {
      action: 'answer_question',
      question_id: 'question-1',
      answers: [{ id: 'q1', selected: ['继续'] }],
    },
  })
  assert.equal(answeredResponse.status, 200)
  assert.equal(answeredResponse.json.ok, true)
  assert.equal(answered.length, 1)
  assert.equal(answered[0].id, 'question-1')
  assert.equal(answered[0].answers[0].selected[0], '继续')

  const unregistered = await request(bridge.port, 'POST', '/api/actions', {
    token: 'questions-token',
    body: { action: 'answer_question', question_id: '', answers: [] },
  })
  assert.equal(unregistered.status, 400)
})

test('groups session events into readable conversation rounds without tool or reminder noise', () => {
  const rounds = buildConversationRounds([
    { type: 'turn/start', seq: 1, time: 10, data: { turn: 1 } },
    { type: 'user/message', seq: 2, time: 11, data: { role: 'user', content: [{ type: 'text', text: '<system-reminder>hidden</system-reminder>' }] } },
    { type: 'user/message', seq: 3, time: 12, data: { role: 'user', content: [{ type: 'text', text: '第一个问题' }] } },
    {
      type: 'assistant/message',
      seq: 4,
      time: 13,
      data: {
        turn: 1,
        message: {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: '内部推理不应显示' },
            { type: 'tool-call', id: 'c1', name: 'pwsh', arguments: '{}' },
            { type: 'text', text: '第一轮最终回答' },
          ],
        },
      },
    },
    { type: 'tool/call', seq: 5, time: 14, data: { turn: 1, name: 'pwsh' } },
    { type: 'turn/end', seq: 6, time: 15, data: { turn: 1, reason: { kind: 'completed' } } },
    { type: 'turn/start', seq: 7, time: 20, data: { turn: 2 } },
    { type: 'user/message', seq: 8, time: 21, data: { role: 'user', content: [{ type: 'text', text: '第二个问题' }] } },
    {
      type: 'assistant/message',
      seq: 9,
      time: 22,
      data: { turn: 2, message: { role: 'assistant', content: [{ type: 'text', text: '第二轮解释\n包含多行输出' }] } },
    },
    { type: 'turn/end', seq: 10, time: 23, data: { turn: 2, reason: { kind: 'completed' } } },
  ])
  assert.equal(rounds.length, 2)
  assert.equal(rounds[0].turn, 1)
  assert.equal(rounds[0].status, 'completed')
  assert.deepEqual(rounds[0].user.map((item) => item.text), ['第一个问题'])
  assert.deepEqual(rounds[0].assistant.map((item) => item.text), ['第一轮最终回答'])
  assert.equal(rounds[1].assistant[0].text, '第二轮解释\n包含多行输出')
})

test('serves conversation rounds over the authenticated HTTP API', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-agent-bridge-conversation-'))
  const discoveryFile = path.join(directory, 'dsh-bridge.json')
  const { ctx } = createHarness()
  const bridge = new AgentBridge(ctx, {
    port: 0,
    discoveryFile,
    refreshMs: 60000,
    maxEvents: 20,
    bodyLimitBytes: 4096,
    refreshTimeoutMs: 2000,
    actionTimeoutMs: 2000,
  }, { version: '1.3.1', dshVersion: '0.3.0-rc.5', token: 'conversation-token' })
  t.after(async () => {
    await bridge.close()
    fs.rmSync(directory, { recursive: true, force: true })
  })
  await bridge.start()
  const response = await request(bridge.port, 'GET', '/api/conversation?session_id=session-alpha', { token: 'conversation-token' })
  assert.equal(response.status, 200)
  assert.equal(response.json.sessionId, 'session-alpha')
  assert.equal(response.json.rounds[0].user[0].text, '请继续')
  assert.equal(response.json.rounds[0].assistant[0].text, '已完成')
  assert.equal((await request(bridge.port, 'GET', '/api/conversation?session_id=session-alpha')).status, 401)
})

test('loads workspace Leader Skill into one agent scope, injects /leader, and reloads file changes', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-agent-bridge-leader-skill-'))
  const discoveryFile = path.join(directory, 'dsh-bridge.json')
  const skillFile = path.join(directory, 'SKILL.md')
  const writeSkill = (marker) => fs.writeFileSync(skillFile, [
    '---',
    'name: "leader"',
    'description: "Leader orchestration playbook"',
    'whenToUse: "When coordinating subagents"',
    '---',
    '',
    '# Leader 原则',
    '',
    marker,
    '',
  ].join('\n'))
  writeSkill('FIRST_VERSION')
  const { ctx, calls, agents } = createHarness()
  const bridge = new AgentBridge(ctx, {
    port: 0,
    discoveryFile,
    leaderSkillFile: skillFile,
    refreshMs: 60000,
    maxEvents: 20,
    bodyLimitBytes: 4096,
    refreshTimeoutMs: 2000,
    actionTimeoutMs: 2000,
  }, {
    version: '0.2.0',
    dshVersion: '0.3.0-rc.5',
    token: 'skill-token',
  })
  t.after(async () => {
    await bridge.close()
    fs.rmSync(directory, { recursive: true, force: true })
  })
  await bridge.start()
  const port = bridge.port
  const token = 'skill-token'

  const before = await request(port, 'GET', '/api/leader?session_id=session-alpha', { token })
  assert.equal(before.status, 200)
  assert.equal(before.json.leaderSkill.available, true)
  assert.equal(before.json.leaderSkill.loaded, false)
  assert.equal(before.json.leaderSkill.name, 'leader')
  assert.equal(before.json.leaderSkill.description, 'Leader orchestration playbook')
  assert.equal(before.json.leaderSkill.file, skillFile)
  assert.equal(before.json.leaderSkill.provider, null)

  const loaded = await request(port, 'POST', '/api/actions', {
    token,
    body: { action: 'load_leader_skill', session_id: 'session-alpha' },
  })
  assert.equal(loaded.status, 200)
  assert.equal(loaded.json.ok, true)
  assert.equal(loaded.json.accepted, true)
  assert.equal(loaded.json.mode, 'steer')
  assert.equal(loaded.json.skill.name, 'leader')
  assert.equal(loaded.json.skill.content, undefined)
  assert.equal(loaded.json.leaderSkill.loaded, true)
  assert.equal(loaded.json.leaderSkill.provider, 'agent-dashboard')
  assert.equal(calls.skills.length, 1)
  const registration = calls.skills[0]
  assert.equal(registration.name, 'leader')
  assert.equal(registration.description, 'Leader orchestration playbook')
  assert.equal(registration.whenToUse, 'When coordinating subagents')
  assert.equal(registration.source, 'runtime')
  assert.equal(registration.provider, 'agent-dashboard')
  assert.equal(registration.path, skillFile)
  assert.deepEqual(registration.resourceBase, { kind: 'directory', path: directory })
  assert.equal(registration.invocation.modelInvocable, true)
  assert.equal(registration.invocation.userInvocable, true)
  assert.match(registration.content, /^# Leader 原则/)
  assert.match(registration.content, /FIRST_VERSION/)
  assert.equal(calls.prompts.length, 1)
  assert.equal(calls.prompts[0].request.mode, 'steer')
  assert.equal(calls.prompts[0].request.sessionId, 'session-alpha')
  assert.match(calls.prompts[0].request.content[0].text, /^\/leader\n/)
  assert.match(calls.prompts[0].request.content[0].text, /装载 Leader Skill/)

  const after = await request(port, 'GET', '/api/leader?session_id=session-alpha', { token })
  assert.equal(after.json.leaderSkill.loaded, true)
  assert.equal(after.json.leaderSkill.provider, 'agent-dashboard')

  writeSkill('SECOND_VERSION')
  const reloaded = await request(port, 'POST', '/api/actions', {
    token,
    body: { action: 'load_leader_skill', session_id: 'session-alpha' },
  })
  assert.equal(reloaded.status, 200)
  assert.equal(calls.skills.length, 2)
  assert.equal(calls.skillDisposes, 1)
  assert.match(calls.skills[1].content, /SECOND_VERSION/)
  assert.ok(calls.prompts[1].request.requestId !== calls.prompts[0].request.requestId)

  agents.get('session-alpha').status = 'idle'
  const idle = await request(port, 'POST', '/api/actions', {
    token,
    body: { action: 'load_leader_skill', session_id: 'session-alpha' },
  })
  assert.equal(idle.status, 200)
  assert.equal(idle.json.mode, 'queue')
  assert.equal(calls.prompts.at(-1).request.mode, 'queue')
  assert.equal(calls.skillDisposes, 2)

  fs.renameSync(skillFile, `${skillFile}.bak`)
  const missing = await request(port, 'POST', '/api/actions', {
    token,
    body: { action: 'load_leader_skill', session_id: 'session-alpha' },
  })
  assert.equal(missing.status, 400)
  assert.match(missing.json.error, /未找到 Leader Skill 文件/)
  const missingStatus = await request(port, 'GET', '/api/leader?session_id=session-alpha', { token })
  assert.equal(missingStatus.status, 200)
  assert.equal(missingStatus.json.leaderSkill.available, false)
  assert.equal(missingStatus.json.leaderSkill.loaded, false)
  fs.renameSync(`${skillFile}.bak`, skillFile)

  const unknown = await request(port, 'POST', '/api/actions', {
    token,
    body: { action: 'load_leader_skill', session_id: 'session-missing' },
  })
  assert.equal(unknown.status, 404)
  const noSession = await request(port, 'POST', '/api/actions', {
    token,
    body: { action: 'load_leader_skill' },
  })
  assert.equal(noSession.status, 400)
  assert.match(noSession.json.error, /session_id/)
  const unauthorized = await request(port, 'POST', '/api/actions', {
    body: { action: 'load_leader_skill', session_id: 'session-alpha' },
  })
  assert.equal(unauthorized.status, 401)

  const disposesBeforeClose = calls.skillDisposes
  await bridge.close()
  assert.equal(calls.skillDisposes, disposesBeforeClose + 1)
})
