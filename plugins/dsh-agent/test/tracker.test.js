import test from 'node:test'
import assert from 'node:assert/strict'
import { ActivityTracker, clipText, textFromContent } from '../lib/bridge/tracker.js'

test('extracts readable text from DSH content blocks', () => {
  assert.equal(textFromContent('hello'), 'hello')
  assert.equal(textFromContent([
    { type: 'text', text: '第一行' },
    { type: 'image', attachment: { attachmentId: 'x' } },
    { type: 'text', text: '第二行' },
    { type: 'tool-call', name: 'pwsh' },
  ]), '第一行\n[图片]\n第二行\n调用 pwsh')
  assert.equal(clipText(' a \n b ', 10), 'a b')
  assert.equal(clipText('abcdefghij', 6), 'abcde…')
})

test('tracks turns, messages, tools, titles and bounded activity', () => {
  let clock = 100
  const tracker = new ActivityTracker({ maxEvents: 3, now: () => ++clock })
  const session = { id: 'session-a' }

  tracker.onAgentCreated({ id: 'session-a', status: 'running' })
  let result = tracker.onSessionEvent(session, { type: 'turn/start', time: 101, data: { turn: 2 } })
  assert.equal(result.changed, true)
  assert.equal(result.refresh, true)
  assert.equal(tracker.get('session-a').turn, 2)

  tracker.onSessionEvent(session, { type: 'step/start', time: 102, data: { step: 1 } })
  const reminder = tracker.onSessionEvent(session, { type: 'user/message', time: 102.5, data: { content: [{ type: 'text', text: '<system-reminder>runtime context</system-reminder>' }] } })
  assert.deepEqual(reminder, { changed: false, activity: null, refresh: false })
  assert.equal(tracker.get('session-a').lastUserText, null)
  tracker.onSessionEvent(session, { type: 'user/message', time: 103, data: { content: [{ type: 'text', text: '请继续' }] } })
  tracker.onSessionEvent(session, { type: 'tool/call', time: 104, data: { callId: 'call-1', name: 'pwsh', arguments: '{"command":"Get-Date"}' } })
  assert.equal(tracker.get('session-a').currentTool, 'pwsh')

  tracker.onSessionEvent(session, { type: 'tool/result', time: 105, data: { message: { toolCallId: 'call-1', content: [{ type: 'text', text: '2026-01-01' }] } } })
  assert.equal(tracker.get('session-a').currentTool, null)
  tracker.onSessionEvent(session, { type: 'assistant/message', time: 106, data: { message: { content: [{ type: 'text', text: '已完成' }] } } })
  tracker.onSessionEvent(session, { type: 'session/title', time: 107, data: { title: '实时桥接测试' } })
  assert.equal(tracker.get('session-a').title, '实时桥接测试')

  assert.equal(tracker.events.length, 3)
  assert.equal(tracker.events[0].kind, 'assistant')
  assert.equal(tracker.eventsSnapshot(() => '实时桥接测试')[0].sessionTitle, '实时桥接测试')

  tracker.onSessionEvent(session, { type: 'turn/end', time: 108, data: { turn: 2, reason: { kind: 'completed' } } })
  assert.equal(tracker.get('session-a').turn, 2)
  assert.equal(tracker.get('session-a').currentTool, null)
  assert.match(tracker.get('session-a').lastActivity.text, /完成/)
})

test('handles concurrent tools, errors, status transitions and disposal', () => {
  let clock = 0
  const tracker = new ActivityTracker({ maxEvents: 20, now: () => ++clock })
  tracker.onAgentCreated({ id: 'session-b', status: 'idle' })
  assert.equal(tracker.onAgentStatus({ id: 'session-b' }, 'running'), true)
  assert.equal(tracker.get('session-b').status, 'running')
  assert.equal(tracker.onAgentStatus({ id: 'session-b' }, 'running'), false)

  tracker.onSessionEvent({ id: 'session-b' }, { type: 'tool/call', time: 10, data: { callId: 'a', name: 'read', arguments: '{}' } })
  tracker.onSessionEvent({ id: 'session-b' }, { type: 'tool/call', time: 11, data: { callId: 'b', name: 'search', arguments: '{}' } })
  assert.equal(tracker.get('session-b').currentTool, 'search')
  tracker.onSessionEvent({ id: 'session-b' }, { type: 'tool/result', time: 12, data: { message: { toolCallId: 'b', content: [] }, failed: false } })
  assert.equal(tracker.get('session-b').currentTool, 'read')

  const errorActivity = tracker.onAgentError('session-b', 3, 2, new Error('network down'))
  assert.equal(errorActivity.kind, 'error')
  assert.equal(tracker.get('session-b').lastError, 'network down')

  tracker.onAgentDisposed('session-b')
  assert.equal(tracker.get('session-b').live, false)
  assert.equal(tracker.get('session-b').status, 'cold')
  assert.equal(tracker.get('session-b').currentTool, null)

  const ignored = tracker.onSessionEvent({ id: 'session-b' }, { type: 'request/header', time: 13, data: {} })
  assert.deepEqual(ignored, { changed: false, activity: null, refresh: false })
})
