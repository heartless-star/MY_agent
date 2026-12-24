import test from 'node:test'
import assert from 'node:assert/strict'
import { QuestionBridge, installQuestionBridge } from '../lib/question-bridge.js'

const questions = [
  {
    id: 'q1',
    question: '选择压缩方式？',
    header: '压缩',
    options: [{ label: '自动', description: '空闲时压缩' }, { label: '手动' }],
  },
  {
    id: 'q2',
    question: '还有补充吗？',
    multiSelect: true,
    options: [{ label: '性能' }, { label: '兼容性' }],
  },
]

function request(overrides = {}) {
  return {
    agent: { id: 'session-q', session: { id: 'session-q' } },
    questions,
    signal: new AbortController().signal,
    ...overrides,
  }
}

test('mirrors a question, accepts the dashboard answer, and cancels the native UI branch', async () => {
  const bridge = new QuestionBridge({})
  const req = request()
  let seenSignal = null
  const next = () => {
    seenSignal = req.signal
    return new Promise((resolve, reject) => {
      req.signal.addEventListener('abort', () => {
        const error = new Error('native UI aborted')
        error.code = 'ASK_ABORTED'
        reject(error)
      }, { once: true })
    })
  }
  const waiting = bridge.handleRequest(req, next)
  const pending = bridge.publicQuestions()
  assert.equal(pending.length, 1)
  assert.equal(pending[0].state, 'pending')
  assert.equal(pending[0].questions[0].options.length, 2)
  assert.equal(pending[0].questions[0].intent, undefined)

  await assert.rejects(
    () => bridge.answerQuestion(pending[0].id, [{ id: 'q1', selected: ['自动'] }]),
    /必须为每个问题提交/,
  )
  const accepted = await bridge.answerQuestion(pending[0].id, [
    { id: 'q1', selected: ['自动'], custom: '仅在空闲时' },
    { id: 'q2', selected: ['性能'], custom: '低内存' },
  ])
  assert.equal(accepted.accepted, true)
  const answer = await waiting
  assert.deepEqual(answer, {
    answers: [
      { id: 'q1', selected: [], custom: '仅在空闲时' },
      { id: 'q2', selected: ['性能'], custom: '低内存' },
    ],
  })
  assert.equal(seenSignal.aborted, true)
  assert.equal(bridge.publicQuestions().length, 0)
  await assert.rejects(() => bridge.answerQuestion(pending[0].id, []), /问题已结束或不存在/)
})

test('native DSH answer wins and closes the dashboard card', async () => {
  let changed = 0
  const bridge = new QuestionBridge({}, { onChange: () => { changed += 1 } })
  const req = request()
  const answer = await bridge.handleRequest(req, async () => ({
    answers: [{ id: 'q1', selected: ['手动'] }, { id: 'q2', selected: [] }],
  }))
  assert.deepEqual(answer.answers, [{ id: 'q1', selected: ['手动'] }, { id: 'q2', selected: [] }])
  assert.equal(bridge.publicQuestions().length, 0)
  assert.ok(changed >= 2)
})

test('timed question becomes continued and is answerable through userQuestions.answer', async () => {
  const calls = []
  const ctx = {
    get(name) {
      if (name !== 'userQuestions') return undefined
      return {
        answer(agent, callId, answer) {
          calls.push({ agent, callId, answer })
          return true
        },
      }
    },
  }
  const bridge = new QuestionBridge(ctx)
  const req = request({ wait: { callId: 'call-1', timed: true } })
  const next = async () => {
    const error = new Error('user question timed out before the user answered')
    error.code = 'ASK_TIMED_OUT'
    throw error
  }
  await assert.rejects(() => bridge.handleRequest(req, next), /timed out/)
  const pending = bridge.publicQuestions()
  assert.equal(pending.length, 1)
  assert.equal(pending[0].state, 'continued')
  assert.equal(pending[0].callId, 'call-1')
  assert.equal(pending[0].timed, true)
  const accepted = await bridge.answerQuestion(pending[0].id, [
    { id: 'q1', selected: ['自动'] },
    { id: 'q2', selected: ['兼容性'] },
  ])
  assert.equal(accepted.state, 'continued')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].callId, 'call-1')
  assert.deepEqual(calls[0].answer.answers, [
    { id: 'q1', selected: ['自动'] },
    { id: 'q2', selected: ['兼容性'] },
  ])
  assert.equal(bridge.publicQuestions().length, 0)
})

test('approval/plan-review intents and malformed requests stay on the native path', async () => {
  const bridge = new QuestionBridge({})
  const native = { answers: [{ id: 'q1', selected: ['允许'] }] }
  let nextCalled = 0
  const approval = {
    agent: { id: 'session-q', session: { id: 'session-q' } },
    questions: [{
      id: 'q1',
      question: '允许执行？',
      intent: { kind: 'approval', approve: '允许', reject: '拒绝' },
      options: [{ label: '允许' }, { label: '拒绝' }],
    }],
  }
  const answer = await bridge.handleRequest(approval, async () => {
    nextCalled += 1
    return native
  })
  assert.deepEqual(answer, native)
  assert.equal(nextCalled, 1)
  assert.equal(bridge.publicQuestions().length, 0)
  const missingAgent = await bridge.handleRequest({ questions }, async () => {
    nextCalled += 1
    return native
  })
  assert.deepEqual(missingAgent, native)
  assert.equal(nextCalled, 2)
})

test('installs a prepended global listener and disposes without breaking native UI', async () => {
  const handlers = []
  const cleanups = []
  const ctx = {
    on(event, listener, options) { handlers.push({ event, listener, options }) },
    effect(factory, label) { cleanups.push({ dispose: factory(), label }) },
  }
  const bridge = installQuestionBridge(ctx)
  assert.equal(handlers.length, 1)
  assert.equal(handlers[0].event, 'user-questions/request')
  assert.deepEqual(handlers[0].options, { prepend: true, global: true })
  assert.equal(cleanups.length, 1)
  bridge.dispose()
  assert.equal(bridge.stopped, true)
})
