import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  installWorkerSkillLoader,
  isSubagentAgent,
  WORKER_SKILL_SECTION_NAME,
  WORKER_SKILL_SECTION_ORDER,
} from '../lib/worker-loader.js'

function writeWorkerSkill(dir, marker = 'WORKER_CASE_MARKER') {
  const file = path.join(dir, 'SKILL.md')
  fs.writeFileSync(file, [
    '---',
    'name: "worker"',
    'description: "Subagent execution playbook"',
    'whenToUse: "When assigned as a subagent"',
    '---',
    '',
    '# 子智能体 Worker',
    '',
    marker,
    '',
  ].join('\n'))
  return file
}

function createAgent(id, origin, { withServices = true } = {}) {
  const registrations = []
  const sections = []
  const disposed = { registrations: 0, sections: 0 }
  const skills = {
    register(definition) {
      registrations.push(definition)
      return () => { disposed.registrations += 1 }
    },
  }
  const systemPrompt = {
    section(definition) {
      sections.push(definition)
      return () => { disposed.sections += 1 }
    },
  }
  const ctx = {
    get(name) {
      if (!withServices) return undefined
      if (name === 'skills') return skills
      if (name === 'systemPrompt') return systemPrompt
      return undefined
    },
  }
  return {
    id,
    session: { header: { origin, ...(origin === 'subagent' ? { parentSession: 'parent-1' } : {}) } },
    ctx,
    registrations,
    sections,
    disposed,
  }
}

function createRootCtx(liveAgents = []) {
  const handlers = new Map()
  const warnings = []
  return {
    handlers,
    warnings,
    ctx: {
      agents: { list: () => liveAgents },
      logger: { warn(message) { warnings.push(String(message)) } },
      on(event, callback) {
        const list = handlers.get(event) || []
        list.push(callback)
        handlers.set(event, list)
        return () => {}
      },
      get() { return undefined },
    },
  }
}

function fire(root, event, payload) {
  for (const callback of root.handlers.get(event) || []) callback(payload)
}

test('auto-loads Worker Skill into newly created subagents only and unloads with the child', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-agent-worker-loader-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = writeWorkerSkill(dir)
  const root = createRootCtx()
  installWorkerSkillLoader(root.ctx, { workerSkillFile: file })

  const child = createAgent('child-1', 'subagent')
  const parent = createAgent('parent-1', undefined)
  const side = createAgent('side-1', 'side')
  const custom = createAgent('custom-1', 'subagent')
  assert.equal(isSubagentAgent(child), true)
  assert.equal(isSubagentAgent(parent), false)
  assert.equal(isSubagentAgent(side), false)
  assert.equal(isSubagentAgent(custom), true)

  // Repeated delivery must not duplicate the Agent-scoped registrations.
  fire(root, 'agent/created', { agent: child })
  fire(root, 'agent/created', { agent: child })
  assert.equal(child.registrations.length, 1)
  assert.equal(child.sections.length, 1)
  assert.equal(child.registrations[0].name, 'worker')
  assert.equal(child.registrations[0].description, 'Subagent execution playbook')
  assert.equal(child.registrations[0].whenToUse, 'When assigned as a subagent')
  assert.equal(child.registrations[0].source, 'runtime')
  assert.equal(child.registrations[0].provider, 'agent-dashboard')
  assert.equal(child.registrations[0].path, file)
  assert.deepEqual(child.registrations[0].resourceBase, { kind: 'directory', path: dir })
  assert.equal(child.registrations[0].invocation.modelInvocable, true)
  assert.equal(child.registrations[0].invocation.userInvocable, true)
  assert.equal(child.registrations[0].metadata.loaded_for, 'subagent')
  assert.match(child.registrations[0].content, /WORKER_CASE_MARKER/)
  assert.equal(child.sections[0].name, WORKER_SKILL_SECTION_NAME)
  assert.equal(child.sections[0].order, WORKER_SKILL_SECTION_ORDER)
  assert.equal(child.sections[0].interpolate, false)
  assert.match(child.sections[0].text, /已加载子智能体 Skill：worker/)
  assert.match(child.sections[0].text, /WORKER_CASE_MARKER/)
  assert.match(child.sections[0].text, new RegExp(dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))

  // The main agent and non-subagent side sessions are left alone.
  fire(root, 'agent/created', { agent: parent })
  fire(root, 'agent/created', { agent: side })
  assert.equal(parent.registrations.length, 0)
  assert.equal(parent.sections.length, 0)
  assert.equal(side.registrations.length, 0)
  assert.equal(side.sections.length, 0)

  fire(root, 'agent/disposed', { agent: child })
  assert.deepEqual(child.disposed, { registrations: 1, sections: 1 })
  // A new Agent reusing the same id receives a fresh load.
  const childAgain = createAgent('child-1', 'subagent')
  fire(root, 'agent/created', { agent: childAgain })
  assert.equal(childAgain.registrations.length, 1)
  assert.equal(childAgain.sections.length, 1)
  assert.deepEqual(root.warnings, [])

  // Plugin disposal releases all still-loaded child registrations.
  fire(root, 'dispose', {})
  assert.deepEqual(childAgain.disposed, { registrations: 1, sections: 1 })
})

test('loads already-live subagents on install, skips non-subagents, and tolerates missing files', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-agent-worker-live-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const file = writeWorkerSkill(dir)
  const liveChild = createAgent('live-child', 'subagent')
  const liveParent = createAgent('live-parent', undefined)
  const root = createRootCtx([liveParent, liveChild])
  installWorkerSkillLoader(root.ctx, { workerSkillFile: file })
  assert.equal(liveChild.registrations.length, 1)
  assert.equal(liveChild.sections.length, 1)
  assert.equal(liveParent.registrations.length, 0)
  assert.equal(liveParent.sections.length, 0)
  fire(root, 'dispose', {})

  const missing = createRootCtx()
  installWorkerSkillLoader(missing.ctx, { workerSkillFile: path.join(dir, 'missing.md') })
  const child = createAgent('child-2', 'subagent')
  assert.doesNotThrow(() => fire(missing, 'agent/created', { agent: child }))
  assert.equal(child.registrations.length, 0)
  assert.equal(child.sections.length, 0)
  assert.ok(missing.warnings.some((message) => /Worker Skill/.test(message) && /未找到/.test(message)))

  const noServices = createRootCtx()
  installWorkerSkillLoader(noServices.ctx, { workerSkillFile: file })
  const childWithoutServices = createAgent('child-3', 'subagent', { withServices: false })
  assert.doesNotThrow(() => fire(noServices, 'agent/created', { agent: childWithoutServices }))
  assert.ok(noServices.warnings.some((message) => /未能装载/.test(message)))
})
