import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply as applyMemory, resolveConfig as resolveMemoryConfig } from './lib/memory/index.js'
import { apply as applyBridge, resolveConfig as resolveBridgeConfig } from './lib/bridge/plugin.js'
import { installWorkerSkillLoader } from './lib/worker-loader.js'
import { installIdleAutoCompactor, resolveAutoCompactConfig } from './lib/auto-compactor.js'
import { AGENT_STATUS_GUIDANCE, installAgentStatusTool } from './lib/status-reporter.js'

export const name = 'local-agent'
export const inject = ['tools', 'systemPrompt', 'skills', 'agents', 'sessionController']
const PACKAGE_ROOT = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_WORKER_SKILL_FILE = path.join(PACKAGE_ROOT, '..', '..', 'skills', 'worker', 'SKILL.md')

/**
 * Resolve the combined configuration for the unified Host-only agent plugin.
 * Memory options: dbPath, skillsDir, providerName, maxDetailChars, defaultSearchLimit.
 * Bridge options: port, discoveryFile, leaderSkillFile, refreshMs, maxEvents,
 * bodyLimitBytes, refreshTimeoutMs, actionTimeoutMs.
 * Worker option: workerSkillFile, automatically loaded into delegated subagents.
 * @param {Record<string, any>} [raw]
 */
export function resolveConfig(raw = {}) {
  const input = raw && typeof raw === 'object' ? raw : {}
  return {
    ...resolveMemoryConfig(input),
    ...resolveBridgeConfig(input),
    ...resolveAutoCompactConfig(input),
    workerSkillFile: path.resolve(
      String(input.workerSkillFile || DEFAULT_WORKER_SKILL_FILE),
    ),
  }
}

/**
 * Unified Host-only DSH plugin: project memory + user preferences + curated
 * skill publishing + loopback live bridge + Agent Leader data + dynamic
 * workspace Leader Skill loading.
 * @param {any} ctx
 * @param {Record<string, any>} [rawConfig]
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolveConfig(rawConfig)
  applyMemory(ctx, config)
  const bridge = applyBridge(ctx, config)
  installAgentStatusTool(ctx, bridge)
  if (typeof ctx.systemPrompt?.section === 'function') {
    ctx.systemPrompt.section({
      name: 'local-agent:status-guidance',
      order: 855,
      interpolate: false,
      text: AGENT_STATUS_GUIDANCE,
    })
  }
  installWorkerSkillLoader(ctx, config)
  installIdleAutoCompactor(ctx, config)
}
