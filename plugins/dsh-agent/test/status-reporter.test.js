import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AGENT_STATUS_GUIDANCE,
  normalizeAgentStatusInput,
  installAgentStatusTool,
} from '../lib/status-reporter.js'

test('normalizes declared agent activity and rejects invalid values', () => {
  assert.deepEqual(normalizeAgentStatusInput({
    status: '  正在定位\n测试失败原因  ',
    phase: 'implementing',
    detail: ' 复现中 ',
  }), {
    status: '正在定位 测试失败原因',
    phase: 'implementing',
    detail: '复现中',
  })
  assert.deepEqual(normalizeAgentStatusInput({ status: '正在等待确认' }), {
    status: '正在等待确认',
    phase: null,
    detail: null,
  })
  assert.throws(() => normalizeAgentStatusInput({ status: '   ' }), /status 不能为空/)
  assert.throws(() => normalizeAgentStatusInput({ status: 'x', phase: 'idle' }), /phase 必须是/)
  assert.throws(() => normalizeAgentStatusInput({ status: 'x'.repeat(241) }), /不能超过 240/)
  assert.throws(() => normalizeAgentStatusInput({ status: 'x', detail: 'd'.repeat(1001) }), /不能超过 1000/)
  assert.match(AGENT_STATUS_GUIDANCE, /report_agent_status/)
})

test('registers report_agent_status and forwards the live agent session', async () => {
  let registered = null
  const reported = []
  const ctx = {
    tools: {
      register(tool) {
        registered = tool
        return () => {}
      },
    },
  }
  const bridge = {
    reportAgentStatus(agent, input) {
      reported.push({ agent, input })
      return { sessionId: agent.id, ...normalizeAgentStatusInput(input), updatedAt: 123 }
    },
  }
  const dispose = installAgentStatusTool(ctx, bridge)
  assert.equal(typeof dispose, 'function')
  assert.equal(registered.name, 'report_agent_status')
  assert.equal(registered.parameters.required.includes('status'), true)
  const value = await registered.execute(
    { status: '正在验证仪表盘提问卡片', phase: 'testing' },
    { agent: { id: 'session-status-test' } },
  )
  assert.equal(value.sessionId, 'session-status-test')
  assert.equal(value.status, '正在验证仪表盘提问卡片')
  assert.equal(value.phase, 'testing')
  assert.equal(reported.length, 1)
  assert.equal(reported[0].agent.id, 'session-status-test')
  await assert.rejects(
    () => registered.execute({ status: '没有调用者' }, {}),
    /只能由正在运行的 Agent 调用/,
  )
})
