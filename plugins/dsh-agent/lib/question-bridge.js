import crypto from 'node:crypto'

const MAX_QUESTIONS = 12
const MAX_ANSWER_TEXT = 4000

function normalizeError(error) {
  return error instanceof Error ? error.message : String(error ?? '未知错误')
}

function isTimedOutError(error) {
  if (!error || typeof error !== 'object') return false
  if (error.code === 'ASK_TIMED_OUT') return true
  return /timed out/i.test(String(error.message || ''))
}

function publicQuestions(questions) {
  return questions.map((question) => ({
    id: String(question.id),
    question: String(question.question || ''),
    ...(question.header ? { header: String(question.header) } : {}),
    ...(question.detail ? { detail: String(question.detail) } : {}),
    ...(question.multiSelect === true ? { multiSelect: true } : {}),
    options: Array.isArray(question.options)
      ? question.options.map((option) => ({
        label: String(option?.label || ''),
        ...(option?.description ? { description: String(option.description) } : {}),
      })).filter((option) => option.label)
      : [],
  }))
}

function isBridgeableQuestion(request) {
  const questions = Array.isArray(request?.questions) ? request.questions : []
  if (!request?.agent || questions.length === 0 || questions.length > MAX_QUESTIONS) return false
  // Approval and plan-review intents keep their native DSH UI and permissions flow.
  return questions.every((question) => (
    question
    && typeof question === 'object'
    && typeof question.id === 'string'
    && question.id.length > 0
    && typeof question.question === 'string'
    && question.intent === undefined
  ))
}

function normalizeAnswerBatch(questions, rawAnswers) {
  if (!Array.isArray(rawAnswers)) throw new Error('answers 必须是数组')
  const expected = new Set(questions.map((question) => String(question.id)))
  const seen = new Map()
  for (const raw of rawAnswers) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string') {
      throw new Error('answers 中每一项都必须包含 id')
    }
    if (!expected.has(raw.id)) throw new Error(`回答包含未知问题：${raw.id}`)
    if (seen.has(raw.id)) throw new Error(`问题被重复回答：${raw.id}`)
    const selected = raw.selected === undefined ? [] : raw.selected
    if (!Array.isArray(selected) || !selected.every((item) => typeof item === 'string')) {
      throw new Error(`问题 ${raw.id} 的 selected 必须是字符串数组`)
    }
    let custom
    if (raw.custom !== undefined) {
      if (typeof raw.custom !== 'string') throw new Error(`问题 ${raw.id} 的 custom 必须是字符串`)
      custom = raw.custom.trim()
      if (custom.length > MAX_ANSWER_TEXT) throw new Error(`问题 ${raw.id} 的自定义回答过长`)
    }
    seen.set(raw.id, { selected: selected.slice(), ...(custom ? { custom } : {}) })
  }
  if (seen.size !== expected.size) throw new Error('必须为每个问题提交一条回答（跳过时提交空 selected）')
  return {
    answers: questions.map((question) => {
      const id = String(question.id)
      const item = seen.get(id)
      // DSH 语义：单选题的 custom 覆盖选中项，selected 为空；多选题的 custom 作为补充。
      if (item.custom && question.multiSelect !== true) {
        return { id, selected: [], custom: item.custom }
      }
      return {
        id,
        selected: item.selected,
        ...(item.custom ? { custom: item.custom } : {}),
      }
    }),
  }
}

/**
 * Mirrors plain `ask_user_question` requests into the dashboard and accepts
 * answers from either side. DSH's native Web answerer remains in the waterfall
 * as `next()`; the first answer wins and the losing UI branch is cancelled.
 */
export class QuestionBridge {
  constructor(ctx, { onChange } = {}) {
    this.ctx = ctx
    this.onChange = typeof onChange === 'function' ? onChange : () => {}
    /** @type {Map<string, any>} */
    this.records = new Map()
    this.stopped = false
    this.installed = false
  }

  install() {
    if (this.installed) return
    this.installed = true
    if (typeof this.ctx?.on === 'function') {
      this.ctx.on('user-questions/request', (request, next) => this.handleRequest(request, next), {
        prepend: true,
        global: true,
      })
    }
    if (typeof this.ctx?.effect === 'function') {
      this.ctx.effect(() => () => this.dispose(), 'local-agent:question-bridge')
    }
  }

  notify() {
    try { this.onChange() } catch {}
  }

  resolveService(name) {
    try {
      if (typeof this.ctx?.get === 'function') {
        const found = this.ctx.get(name)
        if (found !== undefined) return found
      }
    } catch {}
    return this.ctx?.[name]
  }

  publicQuestions() {
    return Array.from(this.records.values())
      .filter((record) => record.state === 'pending' || record.state === 'continued')
      .sort((left, right) => left.createdAt - right.createdAt)
      .map((record) => ({
        id: record.id,
        sessionId: record.sessionId,
        callId: record.callId,
        state: record.state,
        timed: record.timed,
        createdAt: record.createdAt,
        questions: record.questions,
      }))
  }

  /**
   * @param {any} request AskUserQuestionRequestEvent
   * @param {() => Promise<any>} next
   */
  async handleRequest(request, next) {
    if (!isBridgeableQuestion(request)) return next()
    const agent = request.agent
    const sessionId = String(agent?.session?.id ?? agent?.id ?? '')
    if (!sessionId) return next()
    const id = `question-${crypto.randomUUID()}`
    const callId = request.wait?.callId ? String(request.wait.callId) : null
    const record = {
      id,
      sessionId,
      agent,
      questions: publicQuestions(request.questions),
      callId,
      timed: request.wait?.timed === true,
      state: 'pending',
      createdAt: Date.now(),
      deferred: null,
      uiController: null,
      uiPromise: null,
    }
    const deferred = Promise.withResolvers()
    record.deferred = deferred
    const uiController = new AbortController()
    record.uiController = uiController
    const originalSignal = request.signal
    let uiPromise
    try {
      // The native Web answerer runs through next(); pass a signal we can abort
      // if the dashboard answer wins so its card is released as well.
      request.signal = originalSignal
        ? AbortSignal.any([originalSignal, uiController.signal])
        : uiController.signal
      uiPromise = Promise.resolve().then(() => next())
    } catch (error) {
      this.records.delete(id)
      throw error
    }
    record.uiPromise = uiPromise
    this.records.set(id, record)
    this.notify()
    uiPromise.then((answer) => {
      if (record.state === 'pending') {
        record.state = 'answered'
        this.records.delete(id)
        this.notify()
      }
      if (record.state !== 'dashboard-answered') deferred.resolve(answer)
    }, (error) => {
      if (record.state === 'pending') {
        if (record.timed && record.callId && isTimedOutError(error)) {
          record.state = 'continued'
          record.deferred = null
          this.notify()
        } else {
          record.state = 'closed'
          this.records.delete(id)
          this.notify()
        }
      }
      if (record.state !== 'dashboard-answered') deferred.reject(error)
    })
    return deferred.promise
  }

  /**
   * Submit one dashboard answer batch for a pending or continued question.
   * @param {string} questionId
   * @param {unknown} rawAnswers
   */
  async answerQuestion(questionId, rawAnswers) {
    const record = this.records.get(questionId)
    if (!record) throw new Error('问题已结束或不存在')
    const answer = normalizeAnswerBatch(record.questions, rawAnswers)
    if (record.state === 'continued') {
      if (!record.callId) throw new Error('该问题已结束，无法继续回答')
      const service = this.resolveService('userQuestions')
      if (typeof service?.answer !== 'function') throw new Error('DSH 提问服务不可用，无法提交延迟回答')
      let accepted
      try {
        accepted = await service.answer(record.agent, record.callId, answer)
      } catch (error) {
        throw new Error(normalizeError(error))
      }
      if (!accepted) {
        this.records.delete(questionId)
        this.notify()
        throw new Error('问题已结束，无法再回答')
      }
      this.records.delete(questionId)
      this.notify()
      return { questionId, state: 'continued', accepted: true }
    }
    if (record.state !== 'pending' || !record.deferred) throw new Error('问题已结束，无法回答')
    record.state = 'dashboard-answered'
    this.records.delete(questionId)
    this.notify()
    record.deferred.resolve(answer)
    // Release the native Web answerer's pending card.
    record.uiController?.abort()
    return { questionId, state: 'answered', accepted: true }
  }

  onAgentDisposed(sessionId) {
    let changed = false
    for (const [id, record] of this.records) {
      if (record.sessionId !== String(sessionId)) continue
      if (record.state === 'continued') {
        this.records.delete(id)
        changed = true
      }
    }
    if (changed) this.notify()
  }

  dispose() {
    if (this.stopped) return
    this.stopped = true
    for (const [id, record] of Array.from(this.records.entries())) {
      this.records.delete(id)
      // Detach from the dashboard while letting the native DSH UI answerer keep
      // the pending request; its promise still settles the waiting tool call.
      if (record.state === 'pending') record.state = 'detached'
    }
    this.notify()
  }
}

/**
 * Install the question mirroring listener on the plugin context.
 * @param {any} ctx
 * @param {{ onChange?: () => void }} [options]
 */
export function installQuestionBridge(ctx, options = {}) {
  const bridge = new QuestionBridge(ctx, options)
  bridge.install()
  return bridge
}
