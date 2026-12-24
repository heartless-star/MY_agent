import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply, inject, name } from '../lib/memory/index.js'

const CURATED_INSTRUCTIONS = '# Curated method\n\n1. Inspect the current environment before reusing old conclusions.\n2. Register the tools, prompt guidance, and provider in one pass.\n3. Verify the complete workflow with tests and a live tool call before reporting done.'
const UPDATED_INSTRUCTIONS = `${CURATED_INSTRUCTIONS}\n4. Refresh the published skill after source memory changes.`

test('apply registers eight tools, prompt guidance, a provider, and invalidates it after curated publishing', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-project-memory-plugin-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const tools = new Map()
  const sections = []
  let provider
  let providerControl
  let dispose
  let invalidations = 0
  t.after(() => {
    try {
      dispose?.()
    } catch {
      // The test may already have disposed the plugin.
    }
  })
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
        providerControl = {
          signal: new AbortController().signal,
          invalidate() {
            invalidations += 1
          },
        }
        provider = create(providerControl)
        return () => {}
      },
    },
    on(event, callback) {
      if (event === 'dispose') dispose = callback
      return () => {}
    },
  }
  apply(ctx, { dbPath: path.join(dir, 'memory.sqlite3'), skillsDir: path.join(dir, 'skills') })
  assert.equal(name, 'project-memory')
  assert.deepEqual(inject, ['tools', 'systemPrompt', 'skills'])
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
  ])
  assert.equal(sections.length, 1)
  assert.equal(sections[0].name, 'project-memory:guidance')
  assert.equal(sections[0].interpolate, false)
  assert.match(sections[0].text, /memory_search/)
  assert.match(sections[0].text, /记忆质量门/)
  assert.match(sections[0].text, /skill 质量门/)
  assert.match(sections[0].text, /reuse_check/)
  assert.match(sections[0].text, /preference_list/)
  assert.match(sections[0].text, /用户偏好/)
  assert.match(sections[0].text, /preference_save/)
  assert.match(sections[0].text, /动态发现偏好/)
  assert.match(sections[0].text, /user_confirmed/)
  assert.equal(provider.name, 'project-memory')
  assert.equal(Number.isInteger(providerControl.signal.aborted), false)

  const signal = new AbortController().signal
  const call = (tool, args) => tools.get(tool).execute(args, { signal })
  const saved = await call('memory_save', {
    name: 'Plugin Harness Test',
    summary: 'Verifies tool wiring without a live DSH host.',
    domain: 'testing',
    tech_stack: ['Node.js test runner'],
    process: 'Register the memory tools, prompt guidance, and skill provider. Exercise the full workflow through the tool layer.',
    outcome: 'The plugin wiring test passes end to end.',
  })
  assert.equal(saved.created, true)
  const found = await call('memory_search', { query: 'plugin harness' })
  assert.equal(found.results[0].id, saved.project.id)
  const detail = await call('memory_get', { id: saved.project.id })
  assert.match(detail.markdown, /Verifies tool wiring/)
  assert.equal(detail.truncated, false)

  const publishArgs = {
    project_id: saved.project.id,
    name: 'plugin-harness-test',
    description: 'Regression-test a DSH plugin through its live tool layer.',
    when_to_use: 'When validating tool registration, skill publication, and provider invalidation in a test harness.',
    instructions: CURATED_INSTRUCTIONS,
    reuse_check: true,
  }
  const published = await call('memory_publish_skill', publishArgs)
  assert.equal(published.version, 1)
  assert.equal(invalidations, 1)
  const candidates = await provider.list({ signal })
  assert.deepEqual(candidates.map((candidate) => candidate.name), ['plugin-harness-test'])
  assert.equal(candidates[0].invocation.modelInvocable, false)
  assert.equal(candidates[0].invocation.userInvocable, true)
  const loaded = await provider.get(candidates[0], { signal })
  assert.ok(loaded.content.startsWith('## Agent 执行指令（必须遵守）'))
  assert.ok(loaded.content.includes('1. Inspect the current environment'))
  assert.ok(loaded.content.includes('"reuse_check": true'))
  assert.ok(loaded.content.includes('memory_get({ "id": '))
  assert.ok(loaded.content.includes('memory_save({'))
  const selectivelyLoaded = await call('memory_load_skill', { name: 'plugin-harness-test' })
  assert.match(selectivelyLoaded.content, /Inspect the current environment/)
  assert.equal(selectivelyLoaded.reference_path.endsWith(path.join('plugin-harness-test', 'reference.md')), true)
  const selectiveRender = tools.get('memory_load_skill').output.render({}, selectivelyLoaded)[0].text
  assert.match(selectiveRender, /<skill_content name="plugin-harness-test">/)
  assert.match(selectiveRender, /只作思路参考/)
  await assert.rejects(() => call('memory_load_skill', { name: 'no-such-skill' }), /was not found/)

  const updated = await call('memory_save', {
    id: saved.project.id,
    lessons: 'Refresh the published skill after updating a memory.',
  })
  assert.equal(updated.created, false)
  assert.deepEqual(updated.project.skill_names, ['plugin-harness-test'])
  assert.equal(updated.project.process, undefined)
  const saveFeedback = tools.get('memory_save').output.render({}, updated)[0].text
  assert.match(saveFeedback, /仍保存上一次发布时的内容/)
  assert.match(saveFeedback, /memory_publish_skill/)
  const republished = await call('memory_publish_skill', {
    ...publishArgs,
    instructions: UPDATED_INSTRUCTIONS,
  })
  assert.equal(republished.version, 2)
  assert.equal(republished.updated, true)
  assert.equal(invalidations, 2)
  const refreshed = await provider.get((await provider.list({ signal }))[0], { signal })
  assert.match(refreshed.content, /Refresh the published skill after source memory changes\./)
  const reference = fs.readFileSync(path.join(dir, 'skills', 'plugin-harness-test', 'reference.md'), 'utf8')
  assert.match(reference, /Refresh the published skill after updating a memory\./)

  const stats = await call('memory_stats', {})
  assert.equal(stats.counts.projects, 1)
  assert.equal(stats.counts.skills, 1)
  assert.equal(stats.counts.preferences, 0)

  const prefGlobal = await call('preference_save', {
    key: 'Reply-Language',
    title: '默认回复语言',
    category: '沟通与表达',
    content: '使用简体中文回复，先给结论。',
    rationale: '用户明确要求。',
    user_confirmed: true,
  })
  assert.equal(prefGlobal.created, true)
  assert.equal(prefGlobal.preference.key, 'reply-language')
  assert.equal(prefGlobal.preference.source, 'agent')
  assert.equal(prefGlobal.preference.strength, 'prefer')
  const prefDomain = await call('preference_save', {
    key: 'reply-language',
    title: '桌面端先给结果',
    content: '桌面端任务先给结果，再补必要步骤。',
    strength: 'must',
    scope_type: 'domain',
    scope_value: '桌面应用',
    user_confirmed: true,
  })
  assert.equal(prefDomain.created, true)
  assert.equal(prefDomain.preference.strength, 'must')
  await assert.rejects(
    () => call('preference_save', { key: 'reply-language', title: '重复', content: '重复', user_confirmed: true }),
    /already exists/,
  )
  await assert.rejects(
    () => call('preference_save', { key: 'bad key', title: 'x', content: 'x', user_confirmed: true }),
    /no spaces/,
  )
  await assert.rejects(
    () => call('preference_save', { key: 'unconfirmed', title: '未确认', content: '不应该直接保存。' }),
    /missing required argument: arguments\.user_confirmed/,
  )
  await assert.rejects(
    () => call('preference_save', { key: 'unconfirmed', title: '未确认', content: '不应该直接保存。', user_confirmed: false }),
    /user_confirmed=true is required/,
  )
  const prefList = await call('preference_list', { context: '正在开发桌面应用' })
  assert.equal(prefList.total, 2)
  assert.equal(prefList.preferences.every((item) => item.applicable === true), true)
  const prefText = tools.get('preference_list').output.render({}, prefList)[0].text
  assert.match(prefText, /应用顺序/)
  assert.match(prefText, /硬约束/)
  assert.match(prefText, /默认倾向/)
  const paused = await call('preference_save', { id: prefDomain.preference.id, enabled: false, title: '桌面端先给结果（暂停）', user_confirmed: true })
  assert.equal(paused.preference.enabled, false)
  assert.equal(paused.preference.content, prefDomain.preference.content)
  assert.equal((await call('preference_list', {})).total, 1)
  assert.equal((await call('preference_list', { include_disabled: true })).total, 2)
  const prefStats = await call('memory_stats', {})
  assert.equal(prefStats.counts.preferences, 2)
  assert.equal(prefStats.preference_summary.enabled, 1)
  assert.equal(prefStats.preference_summary.must, 0)
  assert.equal(prefStats.preference_summary.disabled, 1)
  await assert.rejects(
    () => call('preference_delete', { id: prefGlobal.preference.id, user_confirmed: false }),
    /user_confirmed=true is required/,
  )
  const prefDeleted = await call('preference_delete', { id: prefGlobal.preference.id, user_confirmed: true })
  assert.equal(prefDeleted.deleted, prefGlobal.preference.id)
  assert.equal((await call('preference_list', { include_disabled: true })).total, 1)
  assert.equal(tools.get('preference_save').presentCall({ title: 'x' }).kind, 'edit')

  const toolSearch = tools.get('memory_search')
  assert.equal(toolSearch.presentCall({ query: 'sqlite' }).kind, 'search')
  const rendered = toolSearch.output.render({}, found)
  assert.match(rendered[0].text, /Plugin Harness Test/)
  await assert.rejects(() => call('memory_search', { unknown: true }), /unknown argument/)
  await assert.rejects(() => call('memory_search', { limit: 50 }), /limit must be between 1 and 20/)
  await assert.rejects(() => call('memory_get', {}), /provide id, slug, or name/)
  await assert.rejects(() => call('memory_get', { id: saved.project.id, max_chars: 500 }), /max_chars must be between 1000 and 100000/)
  await assert.rejects(() => call('memory_save', { name: 'Only Name' }), /summary is required/)
  await assert.rejects(
    () => call('memory_save', { name: 'Junk Record', summary: 'Only a summary, no durable value.' }),
    /completed project memory needs classification/,
  )
  await assert.rejects(
    () => call('memory_publish_skill', { ...publishArgs, name: 'unchecked-skill', reuse_check: false }),
    /reuse_check=true is required/,
  )
  await assert.rejects(
    () => call('memory_publish_skill', { ...publishArgs, name: 'dumped-skill', instructions: 'Too short.' }),
    /at least 80 characters/,
  )
  const missingReuseCheck = { ...publishArgs, name: 'missing-reuse-check' }
  delete missingReuseCheck.reuse_check
  await assert.rejects(
    () => call('memory_publish_skill', missingReuseCheck),
    /missing required argument: arguments\.reuse_check/,
  )

  const externalDir = path.join(dir, 'skills', 'external-memory-studio-skill')
  fs.mkdirSync(externalDir, { recursive: true })
  fs.writeFileSync(
    path.join(externalDir, 'SKILL.md'),
    '---\nname: "external-memory-studio-skill"\ndescription: "Created outside the plugin."\nmetadata:\n  managed_by: "dsh-project-memory"\n---\n\n## Agent 执行指令\n\nExternal body.\n',
  )
  const deadline = Date.now() + 2500
  while (invalidations < 3 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.ok(invalidations >= 3, `expected the skills directory watcher to invalidate the provider (got ${invalidations})`)

  assert.equal(typeof dispose, 'function')
  dispose()
  await assert.rejects(() => call('memory_stats', {}), /closed/)
})
