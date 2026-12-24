import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { AgentBridge } from './bridge.js'
import { QuestionBridge } from '../question-bridge.js'

const PACKAGE_DIR = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_ROOT = path.resolve(PACKAGE_DIR, '..', '..', '..', '..')
const PLUGIN_VERSION = '1.5.0'

export const name = 'agent-bridge'
export const inject = ['agents', 'sessionController']

/**
 * Host-only DSH plugin: exposes a loopback-only HTTP + SSE bridge for agent仪表盘.
 * @param {any} ctx
 * @param {Record<string, any>} [rawConfig]
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolveConfig(rawConfig)
  const bridge = new AgentBridge(ctx, config, {
    version: PLUGIN_VERSION,
    dshVersion: detectDshVersion(),
  })
  const questionBridge = new QuestionBridge(ctx, {
    onChange: () => bridge.schedulePublish(0),
  })
  bridge.setQuestionBridge(questionBridge)
  questionBridge.install()

  // All listeners are observers: a failure inside the bridge must never block
  // DSH's own session commits, agent lifecycle, or turn execution.
  ctx.on('session/event', (session, event) => bridge.onSessionEvent(session, event))
  ctx.on('agent/status', (payload) => bridge.onAgentStatus(payload))
  ctx.on('agent/created', (payload) => bridge.onAgentCreated(payload))
  ctx.on('agent/disposed', (payload) => bridge.onAgentDisposed(payload))
  ctx.on('agent/error', (payload) => bridge.onAgentError(payload))
  // DSH 的“删除会话”是归档：归档集合持久化后立即发布快照，避免等待轮询才消失。
  ctx.on('workspace/session-archived', () => bridge.onWorkspaceArchiveChange())
  ctx.on('workspace/session-unarchiving', () => bridge.onWorkspaceArchiveChange(true))
  ctx.on('api-session/added', () => bridge.scheduleRefresh(60))
  ctx.on('api-session/removed', () => bridge.scheduleRefresh(60))
  ctx.on('api-session/activity', () => bridge.scheduleRefresh(120))

  bridge.seedExistingAgents()
  void bridge.start().catch((error) => {
    bridge.startError = error instanceof Error ? error.message : String(error)
    logWarn(ctx, `agent-bridge 启动失败：${bridge.startError}`)
  })

  const cleanup = () => {
    void bridge.close().catch(() => {})
  }
  if (typeof ctx.effect === 'function') ctx.effect(() => cleanup, 'agent-bridge:cleanup')
  else ctx.on('dispose', cleanup)
  return bridge
}

export function resolveConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const port = clampInteger(input.port ?? 0, 0, 65535)
  const discoveryFile = path.resolve(
    String(input.discoveryFile || path.join(DEFAULT_ROOT, 'memory', 'dsh-bridge.json')),
  )
  return {
    port,
    discoveryFile,
    leaderSkillFile: path.resolve(
      String(input.leaderSkillFile || path.join(DEFAULT_ROOT, 'skills', 'leader', 'SKILL.md')),
    ),
    refreshMs: clampInteger(input.refreshMs ?? 2000, 500, 60000),
    maxEvents: clampInteger(input.maxEvents ?? 80, 10, 500),
    bodyLimitBytes: clampInteger(input.bodyLimitBytes ?? 65536, 1024, 1048576),
    refreshTimeoutMs: clampInteger(input.refreshTimeoutMs ?? 5000, 500, 60000),
    actionTimeoutMs: clampInteger(input.actionTimeoutMs ?? 30000, 1000, 300000),
  }
}

function detectDshVersion() {
  const candidates = []
  if (process.env.DSH_INSTALL_DIR) candidates.push(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'))
  }
  candidates.push(path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'))
  for (const candidate of candidates) {
    try {
      const manifest = JSON.parse(fs.readFileSync(candidate, 'utf8'))
      if (typeof manifest.version === 'string' && manifest.name === '@deepseek-ai/dsh') return manifest.version
    } catch {
      // Try the next installation layout.
    }
  }
  return null
}

function logWarn(ctx, message) {
  try {
    ctx.logger?.warn?.(message)
  } catch {
    // Logging is optional; the bridge still serves its last known state.
  }
}

function clampInteger(value, min, max) {
  const number = Number(value)
  if (!Number.isFinite(number)) return min
  return Math.min(max, Math.max(min, Math.trunc(number)))
}
