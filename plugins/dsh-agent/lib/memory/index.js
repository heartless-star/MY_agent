import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ProjectMemoryStore, compactProject, createMemorySkillProvider } from './store.js'

const PACKAGE_DIR = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_ROOT = path.resolve(PACKAGE_DIR, '..', '..', '..', '..')

const GUIDANCE = `## Agent 指令：project-memory（必须执行）

本段是给 agent 的操作协议；调用时机由以下规则决定，不依赖用户使用任何自然语言口令。

1. 【开始任务前：读取并在交谈中收集偏好】在规划或执行任务前调用 \`preference_list({ "context": "<当前项目名、slug 或任务领域；未知可省略>" })\`。只参考 enabled 的条目：\`must\` 是用户的持久硬约束，\`prefer\` 是默认倾向；作用域优先级为 项目 > 领域 > 全局，同一作用域内 must > prefer。用户当前明确指令优先于持久偏好；若冲突，以当前指令为准并简短说明，不要擅自改写偏好。偏好只决定工作方式，不能替代工具结果、事实证据或项目记忆。**每个项目都要保持偏好敏感**：若本次任务将涉及尚未被现有偏好覆盖的主观或可复用选择（语言、语气、审美、技术默认、输出格式、协作边界），可在开始时用一句简短的问题邀请用户补充；已有相关偏好或纯执行任务不必重复询问。
2. 【开始任务前：检索项目记忆】接到新项目、新功能或需要复用历史经验的任务时，在首个执行动作前调用 \`memory_search({ "query": "2–5 个聚焦关键词" })\`；没有明确关键词时调用 \`memory_search({})\` 查看最近项目。
3. 【命中后】对相关结果调用 \`memory_get({ "id": <id> })\` 读取完整过程、踩坑与经验，再决定复用；旧记忆与 Skill 只作**思路参考**（分析框架、检查清单、排查顺序、验证方法与坑点），不是标准答案。必须结合当前任务的目标、约束、版本、环境、数据与用户偏好**具体问题具体分析**，逐项核对相似点与差异点并验证后再决定复用、调整或放弃，不照搬结论或步骤。若记忆返回的 \`skills\` / \`skill_names\` 中有与当前任务相关的项目记忆 Skill，再调用 \`memory_load_skill({ "name": "<精确名称>" })\` 按需读取完整正文；无关的 Skill 不要加载。
4. 【加载 skill】DSH 默认 Skill 目录只包含系统自带 Skill；项目记忆发布的 Skill **不在默认目录中**，必须按上一步在读到相关记忆后通过 \`memory_load_skill\` 选择性加载。若当前任务匹配 DSH 默认目录中的 Skill，则调用 \`skill({ "name": "<精确名称>" })\`，按返回的 \`<skill_instructions>\` 执行，不要重复加载。
5. 【过程维护】如果任务是已有项目的延续或阶段里程碑，可调用 \`memory_save({ "id": <id>, ... })\` 局部更新，只传变化字段；新建记录必须传 \`name\` 与 \`summary\`（1–2 句、≤600 字符）。
6. 【收尾复盘】完成主体工作后，先自行总结：目标是否达成、验证证据是什么、哪些方法/坑点/取舍可迁移；不要机械复述过程。
7. 【自主判断是否保存记忆】由你判断本次是否形成值得长期保留的项目经历。只有确有沉淀价值、且用户没有要求本轮不写入记忆时，才调用 \`memory_save\` 写入：填入 name、summary、domain、tech_stack、process、solution、outcome、pitfalls、lessons、files；更新已有记录传 id。tech_stack 使用稳定、可聚合的技术名（如 SQLite、Python、Flask、Frida、jadx），版本写括号。普通问答、一次性操作、没有新信息，或用户明确说不要保存时，不调用 memory_save。
8. 【自主判断是否发布 skill】由你判断本次经验是否值得做成 Skill：必须可复验、可迁移、能指导至少两个未来任务、与现有 Skill 不重复、不含敏感/一次性信息，且用户未要求本轮不发布；只有全部通过才调用 \`memory_publish_skill({ "project_id": <id>, "name": "<kebab-case>", "description": "...", "when_to_use": "...", "instructions": "<整理后的方法论正文>", "reuse_check": true })\`。没有新方法论或用户说不要发布时，不发布，也不要为了走流程硬造 Skill；在回复中简短说明复盘结论与理由即可。若之后修改来源记忆且 Skill 仍值得保留，必须重新调用 memory_publish_skill 刷新版本。
9. 【记忆质量门】如果决定保存：只在项目完成并验证、或形成明确交付的阶段里程碑时保存；同一项目复用已有记录（先 memory_search，命中则传 id 更新），禁止重复建档。新建且 status=completed 的记录必须同时满足：有 domain 或 tags；有 process 或 solution；有 outcome 或 lessons。不得保存草稿、原始日志、一次性问答、未验证的猜测、密码/token/密钥；敏感信息只写脱敏说明或路径，不写原值。
10. 【skill 质量门：方法论优先】如果决定发布：只发布可迁移、可复验的指导性方法论，不写项目流水账、过程复述或单次结果。必须显式提供 description、when_to_use、经过整理的 instructions（至少 80 字符）与 reuse_check:true。正文要提炼判断依据、取舍标准、成熟方案比较、可复用路径、隐藏坑点与验收方法；产品/桌面类必须覆盖功能设计、审美设计、用户偏好取舍与成熟技术方案比较；逆向/调试类必须覆盖已实现的调试方法、脚本与命令路径、隐藏坑点、本机工具链（如 Frida/模拟器/反编译工具）的性能与限制、同领域成熟路径。发布前确认：a) 不含密码/token/账号/设备/订单等敏感或一次性标识；b) 至少适用于两个不同未来任务（厂商/设备限定方法要在 description 与 when_to_use 标明边界）；c) 名称描述方法而非项目；d) 已有同类方法时更新原 skill，不重复发布。未通过就只保存记忆（若值得）或不保存，不发布 skill。
11. 【项目进行中：动态发现偏好】把每次项目交谈都当作发现用户工作偏好的机会，但只沉淀工作方式，不沉淀任务细节。留意三类信号：a) **明确规则**（“以后都…”“默认…”“不要再…”“记住…”）→ 直接调用 \`preference_save\` 保存，不必重复询问；b) **可能的偏好**（用户纠正、否决、反复选择或称赞某类输出，但尚未说以后都要）→ 先用一句简短的问题确认，说明你建议记录的 \`title\` / \`content\` 与作用域，例如“要我把‘…’记为以后默认偏好吗，还是只用于这次？”；用户明确同意后才保存；c) **一次性要求**（“这次先…”）→ 只照做，不保存。每次只问一个聚焦问题，不打断任务；用户拒绝、要求不要保存或不要再问时遵从，不反复追问。
12. 【收尾：补录与处理冲突】项目收尾复盘时回看本次交谈：若仍有 1–3 条可复用但未确认的候选偏好，用一句话集中询问是否记住，用户选哪条记哪条；没有候选、用户已拒绝或只是普通问答时，不为了收集而提问。保存前先 \`preference_list\` 查重：同主题已有条目传 \`id\` 更新；若与现有偏好冲突，先说明冲突并询问用户是更新、停用旧条目还是仅本次例外，不静默覆盖。Agent 记录的新建偏好用 \`source: "agent"\`，\`evidence\` 写简短依据（如“用户确认：以后默认中文回复”），不粘贴整段聊天。保存后一句话告知已记录的内容；用户可随时要求修改、停用或忘记。
13. 【偏好保存质量门】只有用户明确表达或回答确认后才调用 \`preference_save\`，并必须传 \`user_confirmed: true\`（仅表示当前交谈中确实得到用户明确表达或确认；推断但未确认的候选不得保存）。\`content\` 写成清楚、可执行的行为约定；仅当用户明确视为持久硬约束（“必须/永远/每次都…”）时设 \`strength="must"\`，其余用 \`"prefer"\`。作用域：跨项目通用的语言、通用审美等用 \`global\`；只在某类任务生效的用 \`domain\`；只对某项目生效的用 \`project\`；非全局必须填 \`scope_type\` 与 \`scope_value\`。新建必须提供 \`key\`、\`title\`、\`content\`；更新已有偏好传 \`id\` 且只传变化字段。硬性禁止保存密码/token/密钥、账号隐私、敏感个人特征、一次性任务细节或猜测；用户要求本轮不保存偏好时遵从。
14. 【停用、删除偏好】用户只是暂时不想用时，用 \`preference_save({ "id": <id>, "enabled": false, "user_confirmed": true })\` 停用；只有用户明确要求忘记或删除某条偏好时才调用 \`preference_delete({ "id": <id>, "user_confirmed": true })\`，删除不可恢复。保存、更新、停用或删除后简短告知用户。
15. 【禁止】不得伪造历史项目或工具结果；无法调用工具时明确报告；未实际调用不得声称已保存或已发布。决定不写入记忆或不发布 Skill 时，在回复中用一两句话说明复盘结论与理由即可。`

const PREFERENCE_STRENGTH_LABELS = { must: '硬约束', prefer: '默认倾向' }
const PREFERENCE_SCOPE_LABELS = { global: '全局', domain: '领域', project: '项目' }

export const name = 'project-memory'
export const inject = ['tools', 'systemPrompt', 'skills']

/**
 * Host-only DSH plugin: SQLite project memory plus a skill provider backed by generated SKILL.md bundles.
 * @param {any} ctx
 * @param {Record<string, any>} [rawConfig]
 */
export function apply(ctx, rawConfig = {}) {
  const config = resolveConfig(rawConfig)
  const store = new ProjectMemoryStore(config)

  let skillControl = null
  const providerFactory = createMemorySkillProvider({
    skillsDir: config.skillsDir,
    providerName: config.providerName,
  })
  ctx.skills.registerProvider((control) => {
    skillControl = control
    return providerFactory(control)
  })

  // Changes made by agent仪表盘 (or any external editor) must reach the native
  // skill catalog without a DSH restart. Watch the managed directory and ask the
  // provider registration to invalidate its catalog cache (debounced).
  let skillWatcher = null
  let skillWatchTimer = null
  try {
    skillWatcher = fs.watch(config.skillsDir, { recursive: true }, () => {
      clearTimeout(skillWatchTimer)
      skillWatchTimer = setTimeout(() => {
        try {
          skillControl?.invalidate?.()
        } catch {
          // A disposed registration ignores late invalidations.
        }
      }, 160)
    })
    skillWatcher.on?.('error', () => {})
  } catch {
    skillWatcher = null
  }
  const cleanup = () => {
    clearTimeout(skillWatchTimer)
    try {
      skillWatcher?.close()
    } catch {
      // The watcher may already be closed by the runtime.
    }
    store.close()
  }
  if (typeof ctx.effect === 'function') ctx.effect(() => cleanup, 'project-memory:cleanup')
  else ctx.on('dispose', cleanup)

  ctx.systemPrompt.section({
    name: 'project-memory:guidance',
    order: 850,
    interpolate: false,
    text: GUIDANCE,
  })

  const invalidateSkills = () => skillControl?.invalidate?.()
  for (const tool of buildTools(store, invalidateSkills)) {
    ctx.tools.register(tool)
  }
}

export function resolveConfig(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  const dbPath = path.resolve(String(input.dbPath || path.join(DEFAULT_ROOT, 'memory', 'project-memory.sqlite3')))
  const skillsDir = path.resolve(String(input.skillsDir || path.join(DEFAULT_ROOT, 'memory', 'skills')))
  const providerName = String(input.providerName || 'project-memory')
  if (!/^[a-z0-9][a-z0-9-]*$/.test(providerName) || providerName === 'runtime') {
    throw new Error('providerName must be lowercase kebab-case and must not be "runtime"')
  }
  return {
    dbPath,
    skillsDir,
    providerName,
    maxDetailChars: clampInteger(input.maxDetailChars ?? 20000, 1000, 100000),
    defaultSearchLimit: clampInteger(input.defaultSearchLimit ?? 5, 1, 20),
  }
}

function buildTools(store, invalidateSkills) {
  return [
    makeTool({
      name: 'memory_search',
      title: (args) => `检索项目记忆：${args?.query ? args.query : '最近项目'}`,
      description: 'Search the local SQLite project-memory database for past projects. Call this before starting a new project or when the user refers to earlier work. Use 2–5 focused keywords, in Chinese or English; omit query to list recently updated projects. Results are compact (id, slug, name, summary, domain, tech stack, tags, published skills, relevance score); call memory_get for the full process and lessons.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string', description: 'Focused keywords describing the task, domain, or technology. Omit or pass an empty string to list recent projects.' },
          limit: { type: 'integer', description: 'Maximum matches to return, 1–20. Defaults to the plugin setting (5).' },
        },
      },
      async execute(args) {
        assertNoUnknownKeys(args, ['query', 'limit'])
        if (args.query !== undefined && typeof args.query !== 'string') throw new Error('query must be a string')
        if (args.limit !== undefined && !Number.isInteger(args.limit)) throw new Error('limit must be an integer')
        validateRange(args.limit, 'limit', 1, 20)
        const result = store.search(args.query ?? '', { limit: args.limit })
        return {
          query: result.query,
          terms: result.terms,
          results: result.results.map(compactProject),
        }
      },
      render: renderSearch,
      kind: 'search',
    }),
    makeTool({
      name: 'memory_get',
      title: (args) => `读取项目记忆：${args?.id ?? args?.slug ?? args?.name ?? ''}`,
      description: 'Read one full project memory by id, slug, or exact name. Returns summary, tech stack, problem, process, design decisions, outcome, pitfalls, lessons, key files, published skills, and metadata. Use after memory_search identifies a relevant project.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'integer', description: 'Project memory id from memory_search.' },
          slug: { type: 'string', description: 'Stable project slug when the id is unknown.' },
          name: { type: 'string', description: 'Exact project name when neither id nor slug is known.' },
          max_chars: { type: 'integer', description: 'Maximum Markdown characters to return, 1000–100000. Defaults to maxDetailChars from plugin config (20000).' },
        },
      },
      async execute(args) {
        assertNoUnknownKeys(args, ['id', 'slug', 'name', 'max_chars'])
        if (args.id !== undefined && !Number.isInteger(args.id)) throw new Error('id must be an integer')
        for (const field of ['slug', 'name']) {
          if (args[field] !== undefined && typeof args[field] !== 'string') throw new Error(`${field} must be a string`)
        }
        if (args.max_chars !== undefined && !Number.isInteger(args.max_chars)) throw new Error('max_chars must be an integer')
        validateRange(args.max_chars, 'max_chars', 1000, 100000)
        if (args.id === undefined && !args.slug && !args.name) throw new Error('provide id, slug, or name')
        const project = store.get({ id: args.id, slug: args.slug, name: args.name })
        if (!project) {
          const reference = args.id !== undefined ? `#${args.id}` : JSON.stringify(args.slug ?? args.name)
          throw new Error(`project memory ${reference} was not found`)
        }
        const maxChars = args.max_chars === undefined ? store.maxDetailChars : clampInteger(args.max_chars, 1000, 100000)
        const rendered = store.formatProjectMarkdown(project, { maxChars })
        return {
          id: project.id,
          slug: project.slug,
          name: project.name,
          summary: project.summary,
          tech_stack: project.tech_stack,
          tags: project.tags,
          skills: project.skills.map((skill) => ({ name: skill.name, description: skill.description, version: skill.version })),
          markdown: rendered.markdown,
          truncated: rendered.truncated,
        }
      },
      render: (value) => value.markdown,
    }),
    makeTool({
      name: 'memory_load_skill',
      title: (args) => `加载记忆 Skill：${args?.name ?? ''}`,
      description: 'Load the full curated instructions of ONE project-memory published Skill by exact name. Memory-curated Skills are intentionally excluded from DSH\'s default skill catalog so they never consume every-turn catalog tokens; call this only after memory_search/memory_get identifies an associated Skill relevant to the current task. Treat the instructions as thinking reference, adapt them to the current problem, and do not load unrelated Skills.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          name: { type: 'string', description: 'Exact kebab-case Skill name from memory_search/memory_get skill_names or skills[].name.' },
        },
        required: ['name'],
      },
      async execute(args) {
        assertNoUnknownKeys(args, ['name'])
        if (typeof args.name !== 'string' || !args.name.trim()) throw new Error('name must be a non-empty string')
        const skill = store.getPublishedSkill(args.name.trim())
        if (!skill) {
          throw new Error(`project-memory Skill ${JSON.stringify(args.name)} was not found; use memory_search/memory_get to find a published Skill name`)
        }
        return skill
      },
      render: renderMemorySkill,
      kind: 'read',
    }),
    makeTool({
      name: 'memory_save',
      title: (args) => `保存项目记忆：${args?.name ?? `#${args?.id ?? ''}`}`,
      description: 'Create or update a project memory only after self-review concludes the experience is worth retaining long-term and the user has not asked to skip memory. Use it after a project is completed or a meaningful milestone is verified. Creating needs name and summary (one or two sentences, at most 600 characters). A new completed record, or one transitioned to completed, is rejected unless it has classification (domain or tags), method (process or solution), and evidence/learning (outcome or lessons). Updating by id changes only supplied fields. Record durable, reusable facts: domain, tech_stack, tags, problem, process (the real journey and architecture), solution (key decisions), outcome (verification evidence), pitfalls, lessons, files, project_path, session_id. Search first and pass id for an existing project to avoid duplicate records. Do not store drafts, raw logs, passwords, tokens, or unverified guesses; keep sensitive details out of memory and write only redacted notes or paths. If the user asked not to save, or the task was routine with no durable value, do not call this tool.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'integer', description: 'Existing project id to update. Only supplied fields change.' },
          slug: { type: 'string', description: 'Stable URL-safe identifier. Optional for new records; also selects a record to update.' },
          name: { type: 'string', description: 'Project name. Required when creating; optional on update.' },
          summary: { type: 'string', description: 'One or two sentences that summarize the project and its result. Required when creating; max 600 characters.' },
          domain: { type: 'string', description: 'Short domain/category, e.g. "DSH 插件", "数据分析".' },
          status: { type: 'string', enum: ['completed', 'active', 'paused'], description: 'Project state; new records default to completed.' },
          problem: { type: 'string', description: 'Problem, constraints, and what success looked like.' },
          process: { type: 'string', description: 'What was actually done, step by step, and the architecture. Markdown is welcome.' },
          solution: { type: 'string', description: 'Key design decisions and why they were chosen.' },
          outcome: { type: 'string', description: 'Delivered result and verification evidence (tests, commands, observed behavior).' },
          pitfalls: { type: 'array', items: { type: 'string' }, description: 'Concrete failure modes, root causes, and fixes.' },
          lessons: { type: 'string', description: 'Reusable lessons and rules of thumb for similar future work.' },
          tech_stack: { type: 'array', items: { type: 'string' }, description: 'Technologies, frameworks, libraries, services, and versions when relevant.' },
          tags: { type: 'array', items: { type: 'string' }, description: 'Short retrieval keywords.' },
          files: { type: 'array', items: { type: 'string' }, description: 'Important files, directories, or artifacts relative to the project.' },
          project_path: { type: 'string', description: 'Workspace or repository path.' },
          session_id: { type: 'string', description: 'Originating DSH session id, if known.' },
        },
      },
      async execute(args) {
        assertNoUnknownKeys(args, ['id', 'slug', 'name', 'summary', 'domain', 'status', 'problem', 'process', 'solution', 'outcome', 'lessons', 'pitfalls', 'tech_stack', 'tags', 'files', 'project_path', 'session_id'])
        const result = store.save(args)
        return { created: result.created, project: compactProject(result.project) }
      },
      render: renderSave,
      kind: 'edit',
    }),
    makeTool({
      name: 'memory_publish_skill',
      title: (args) => `发布 skill：${args?.name ?? ''}`,
      description: 'Publish or update a CURATED, METHODOLOGY-FIRST reusable DSH skill linked to a saved project memory, only after your own post-task review concludes the experience is genuinely worth reusing and the user has not asked to skip saving or publishing. If the task was routine, produced no new methodology, or the user said not to save/publish, do not call this tool. description, when_to_use, curated instructions (at least 80 chars), and reuse_check=true are all required. This is guidance for future agents, not a project diary: distill decision criteria, trade-offs, mature solution comparisons, reusable paths, hidden pitfalls, and verification rules usable for at least two future tasks. Product/desktop skills must cover feature design, aesthetic design, user-preference trade-offs, and mature technology choices. Reverse-engineering/debugging skills must cover implemented debugging methods, script/command paths, hidden pitfalls, local toolchain (Frida/emulator/decompiler) performance and limits, and the mature workflow of that domain. Put project-specific evidence in reference.md; strip passwords, tokens, account/device/order IDs, raw logs, and one-off results; state vendor/device scope in description and when_to_use; name the method, not the project; reuse/update an existing skill for the same method. The tool prepends an explicit "Agent 执行指令" protocol and appends source attribution, then writes SKILL.md and reference.md and invalidates the project-memory provider so the native skill catalog refreshes on the next step. After memory_save changes a published project, call this tool again to refresh the version. Reassigning another project’s skill or replacing an untracked bundle requires overwrite=true.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          project_id: { type: 'integer', description: 'Source project id from memory_save or memory_search.' },
          project_slug: { type: 'string', description: 'Source project slug; alternative to project_id.' },
          name: { type: 'string', description: 'New skill name in kebab-case, 2–64 characters, e.g. "dsh-sqlite-memory-plugin". Must be unique among published memory skills unless updating.' },
          description: { type: 'string', description: 'Required routing description shown in the native skill catalog, max 500 chars. Describe the reusable method and its scope, not the source project.' },
          when_to_use: { type: 'string', description: 'Required task conditions for loading this skill, max 1000 chars. State any vendor/device boundary explicitly.' },
          instructions: { type: 'string', description: 'Required curated Markdown methodology, at least 80 chars. Lead with judgment frameworks, trade-offs, mature solution comparisons, reusable paths, hidden pitfalls, and verification criteria instead of retelling the project. Product/desktop: feature design, aesthetic design, user preference choices, mature stacks. Reverse/debug: implemented Frida/debug methods, script and command paths, local toolchain performance and limits, mature workflow. Keep project evidence in reference.md and remove secrets or one-off identifiers.' },
          reuse_check: { type: 'boolean', description: 'Required to be true. Set it only after verifying: methodology rather than project diary; type-specific dimensions covered (product: features/aesthetics/preferences/mature solutions; reverse/debug: implemented methods/paths/pitfalls/toolchain performance/mature workflow); sanitized of secrets and one-off identifiers; transferable to at least two future tasks with scope stated; name describes the method; an existing same-method skill is reused/updated rather than duplicated.' },
          overwrite: { type: 'boolean', description: 'Allow reassigning a skill published from another project or replacing a managed bundle missing its database row. Default false.' },
        },
        required: ['name', 'description', 'when_to_use', 'instructions', 'reuse_check'],
      },
      async execute(args) {
        assertNoUnknownKeys(args, ['project_id', 'project_slug', 'name', 'description', 'when_to_use', 'instructions', 'reuse_check', 'overwrite'])
        if (args.project_id !== undefined && !Number.isInteger(args.project_id)) throw new Error('project_id must be an integer')
        for (const field of ['project_slug', 'name', 'description', 'when_to_use', 'instructions']) {
          if (args[field] !== undefined && typeof args[field] !== 'string') throw new Error(`${field} must be a string`)
        }
        if (args.reuse_check !== undefined && typeof args.reuse_check !== 'boolean') throw new Error('reuse_check must be a boolean')
        if (args.overwrite !== undefined && typeof args.overwrite !== 'boolean') throw new Error('overwrite must be a boolean')
        const result = store.publishSkill(args)
        invalidateSkills()
        return result
      },
      render: renderPublish,
      kind: 'edit',
    }),
    makeTool({
      name: 'memory_stats',
      title: () => '查看项目记忆统计',
      description: 'Show diagnostics for the local project-memory database: database path, skills directory, schema version, project, skill, and user-preference counts, latest projects, and published skills. Useful for confirming where memory, preferences, and generated skills are stored.',
      parameters: { type: 'object', additionalProperties: false, properties: {} },
      async execute(args) {
        assertNoUnknownKeys(args, [])
        return store.stats()
      },
      render: renderStats,
    }),
    makeTool({
      name: 'preference_list',
      title: (args) => args?.context ? `读取用户偏好：${args.context}` : '读取用户偏好',
      description: 'Read the user\'s saved working preferences before planning or executing a task. Returns enabled preferences by default, with strength (must = persistent hard constraint, prefer = default tendency), scope (project > domain > global for the same topic), content, rationale, and source. Pass context with the current project name, slug, path, or task domain to annotate which scoped preferences are applicable. Disabled entries are excluded unless include_disabled=true. Preferences shape how to work; they never override current explicit user instructions, verified facts, or tool results.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          query: { type: 'string', description: 'Optional keyword filter over key, title, category, content, rationale, scope value, or evidence.' },
          category: { type: 'string', description: 'Optional exact category filter, e.g. "沟通与表达".' },
          scope_type: { type: 'string', enum: ['global', 'domain', 'project'], description: 'Optional scope filter.' },
          context: { type: 'string', description: 'Current project name, slug, path, or task domain. Used only to annotate each scoped preference as applicable or not; omit to see all enabled preferences without applicability annotations.' },
          include_disabled: { type: 'boolean', description: 'Include disabled (paused) preferences for inspection. Default false; never apply disabled entries.' },
        },
      },
      async execute(args) {
        assertNoUnknownKeys(args, ['query', 'category', 'scope_type', 'context', 'include_disabled'])
        if (args.query !== undefined && typeof args.query !== 'string') throw new Error('query must be a string')
        if (args.category !== undefined && typeof args.category !== 'string') throw new Error('category must be a string')
        if (args.context !== undefined && typeof args.context !== 'string') throw new Error('context must be a string')
        if (args.include_disabled !== undefined && typeof args.include_disabled !== 'boolean') throw new Error('include_disabled must be a boolean')
        return store.listPreferences({
          query: args.query ?? '',
          category: args.category ?? '',
          scope_type: args.scope_type ?? '',
          context: args.context ?? '',
          enabled: args.include_disabled === true ? undefined : true,
        })
      },
      render: renderPreferenceList,
      kind: 'search',
    }),
    makeTool({
      name: 'preference_save',
      title: (args) => `保存用户偏好：${args?.title ?? (args?.id !== undefined ? `#${args.id}` : '')}`,
      description: 'Create or update a durable user working preference discovered during a project conversation. Call this when (a) the user explicitly states a future rule ("from now on", "by default", "always/never"), or (b) you noticed a correction, repeated choice, or preference signal and asked one concise confirmation question, and the user explicitly agreed. Do NOT save one-off task details, guesses, passwords/tokens/secrets, account privacy, or sensitive personal traits. user_confirmed=true is REQUIRED and may only be set when the user explicitly expressed or agreed to this preference in the conversation; never set it from a guess. Call preference_list first; create needs key, title, and content. Update existing entries by id and pass only changed fields; creating a duplicate (key, scope_type, scope_value) is rejected. content must be a clear, actionable behavior rule. strength: "must" only for a persistent hard constraint the user explicitly treats as such; otherwise "prefer" (default). scope_type defaults to "global"; "domain" and "project" require scope_value (a domain label, or a project name/slug/path keyword). source defaults to "agent" for new agent-recorded entries; evidence should be a short basis such as "用户确认：以后默认中文回复", without secrets or full transcripts. enabled defaults to true; pass false (with id) to pause without deleting. If a proposed preference conflicts with an existing one, surface the conflict and ask whether to update, disable, or treat it as a one-off exception.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'integer', description: 'Existing preference id to update. Only supplied fields change. Omit to create a new preference.' },
          key: { type: 'string', description: 'Stable topic identifier, 1–64 chars, lowercase letters/numbers/underscore/dots/hyphens or Chinese characters; no spaces. Required to create. Unique within one scope.' },
          title: { type: 'string', description: 'Short human-readable preference name, max 120 chars. Required to create.' },
          category: { type: 'string', description: 'Optional category, e.g. 沟通与表达, 审美与设计, 技术与工具, 工作方式, 质量与验证, 边界与隐私. Defaults to 其他 on create.' },
          content: { type: 'string', description: 'Required to create. The actual preference as a clear, actionable instruction for future agents (max 5000 chars). No secrets or temporary task details.' },
          rationale: { type: 'string', description: 'Optional short reason, context, or boundary for applying this preference (max 1000 chars).' },
          strength: { type: 'string', enum: ['must', 'prefer'], description: 'must = persistent hard constraint explicitly treated as such by the user; prefer = default tendency unless the current task gives a good reason. Defaults to prefer on create.' },
          scope_type: { type: 'string', enum: ['global', 'domain', 'project'], description: 'global applies everywhere; domain applies to a task domain; project applies to a named project. Defaults to global on create.' },
          scope_value: { type: 'string', description: 'Required for domain/project scope: the domain label or project name/slug/path keyword. Must be empty for global scope.' },
          source: { type: 'string', enum: ['user', 'agent', 'import'], description: 'Provenance: user (explicitly entered by user), agent (recorded/summarized by an agent), import. Defaults to agent for new entries from this tool; preserve when updating.' },
          evidence: { type: 'string', description: 'Optional short source note or user quote (max 500 chars). Never store passwords, tokens, account identifiers, or private data here.' },
          enabled: { type: 'boolean', description: 'Whether agents should apply this preference. Defaults to true on create. Pass false to pause; pass true to re-enable.' },
          user_confirmed: { type: 'boolean', description: 'Required to be true. Set true only when the user explicitly stated this preference or answered yes to your concise confirmation question in this conversation. Never set true for an inferred, unconfirmed candidate.' },
        },
        required: ['user_confirmed'],
      },
      async execute(args) {
        assertNoUnknownKeys(args, ['id', 'key', 'title', 'category', 'content', 'rationale', 'strength', 'scope_type', 'scope_value', 'source', 'evidence', 'enabled', 'user_confirmed'])
        if (args.user_confirmed !== true) {
          throw new Error('user_confirmed=true is required: only save after the user explicitly states or confirms this preference in the conversation')
        }
        const payload = { ...args }
        delete payload.user_confirmed
        if (payload.source === undefined && payload.id === undefined) payload.source = 'agent'
        return store.savePreference(payload)
      },
      render: renderPreferenceSave,
      kind: 'edit',
    }),
    makeTool({
      name: 'preference_delete',
      title: (args) => `删除用户偏好：${args?.id !== undefined ? `#${args.id}` : ''}`,
      description: 'Permanently delete one saved user preference by id. Call this only when the user explicitly asks to forget or remove that preference in the current conversation; deletion cannot be undone and the agent will stop reading it. user_confirmed=true is REQUIRED and means the user explicitly asked to delete/forget this preference, not merely that it conflicted with the current task. If the user only wants it paused, prefer preference_save with the id, enabled=false, and user_confirmed=true. Never delete a preference just because it conflicts with the current task; current explicit instructions take precedence for that task and the stored preference should be left for the user to change.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'integer', description: 'Preference id to delete permanently.' },
          user_confirmed: { type: 'boolean', description: 'Required to be true. Set true only when the user explicitly asked to delete or forget this preference in the current conversation.' },
        },
        required: ['id', 'user_confirmed'],
      },
      async execute(args) {
        assertNoUnknownKeys(args, ['id', 'user_confirmed'])
        if (args.user_confirmed !== true) {
          throw new Error('user_confirmed=true is required: only delete when the user explicitly asks to forget or remove this preference')
        }
        return store.deletePreference(args.id)
      },
      render: renderPreferenceDelete,
      kind: 'edit',
    }),
  ]
}

function renderMemorySkill(skill) {
  return [
    `<skill_content name="${skill.name}">`,
    '<skill_resources>',
    `Base directory for this skill: ${skill.directory}`,
    'Resolve relative paths mentioned in this skill against the base directory before loading referenced resources.',
    `Reference file: ${skill.reference_path}`,
    '</skill_resources>',
    '',
    '说明：这是从项目记忆提炼的 Skill，只作思路参考；请结合当前任务的具体目标、约束、版本与环境分析后再决定如何复用。',
    '',
    '<skill_instructions>',
    skill.content,
    '</skill_instructions>',
    '</skill_content>',
  ].join('\n')
}

function makeTool({ name, title, description, parameters, execute, render, kind = 'read' }) {
  return {
    name,
    description,
    parameters,
    host: 'independent',
    output: {
      schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: render(value) }],
    },
    async execute(args, exec) {
      validateAgainstSchema(parameters, args)
      exec?.signal?.throwIfAborted?.()
      return execute(args ?? {}, exec)
    },
    presentCall(args) {
      try {
        return {
          card: 'generic',
          title: title(args && typeof args === 'object' ? args : {}),
          kind,
        }
      } catch {
        return undefined
      }
    },
  }
}

function validateAgainstSchema(schema, value, at = 'arguments') {
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${at} must be an object`)
    const properties = schema.properties ?? {}
    for (const key of schema.required ?? []) {
      if (value[key] === undefined) throw new Error(`missing required argument: ${at}.${key}`)
    }
    for (const key of Object.keys(value)) {
      if (!Object.hasOwn(properties, key)) {
        if (schema.additionalProperties === false) throw new Error(`unknown argument: ${at}.${key}`)
        continue
      }
      if (value[key] !== undefined) validateAgainstSchema(properties[key], value[key], `${at}.${key}`)
    }
    return
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string') throw new Error(`${at} must be a string`)
  } else if (schema.type === 'integer') {
    if (!Number.isInteger(value)) throw new Error(`${at} must be an integer`)
  } else if (schema.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${at} must be a finite number`)
  } else if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') throw new Error(`${at} must be a boolean`)
  } else if (schema.type === 'array') {
    if (!Array.isArray(value)) throw new Error(`${at} must be an array`)
    if (schema.items) {
      for (let index = 0; index < value.length; index += 1) {
        validateAgainstSchema(schema.items, value[index], `${at}[${index}]`)
      }
    }
  }
  if (schema.enum && !schema.enum.includes(value)) {
    throw new Error(`${at} must be one of: ${schema.enum.join(', ')}`)
  }
}

function assertNoUnknownKeys(args, allowed) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('arguments must be an object')
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) throw new Error(`unknown argument: ${key}`)
  }
}

function validateRange(value, name, min, max) {
  if (value !== undefined && (value < min || value > max)) {
    throw new Error(`${name} must be between ${min} and ${max} (got ${value})`)
  }
}

function renderSearch(value) {
  if (!value.results?.length) {
    const qualifier = value.query ? `匹配 “${value.query}” 的` : ''
    return `没有找到${qualifier}项目记忆。把它当作新任务处理；项目完成后用 memory_save 记录。`
  }
  const lines = [
    value.query
      ? `找到 ${value.results.length} 条项目记忆（按相关度排序）：`
      : `最近更新的 ${value.results.length} 条项目记忆：`,
    '',
  ]
  value.results.forEach((item, index) => {
    const meta = [
      item.domain ? `领域：${item.domain}` : null,
      item.tech_stack?.length ? `技术栈：${item.tech_stack.join('、')}` : null,
      item.tags?.length ? `标签：${item.tags.join('、')}` : null,
      item.skill_names?.length ? `Skills：${item.skill_names.map((name) => `\`${name}\``).join('、')}` : null,
      item.score !== undefined ? `相关度：${item.score}` : null,
    ].filter(Boolean)
    lines.push(`${index + 1}. [#${item.id}] ${item.name}（slug: \`${item.slug}\`）`)
    lines.push(`   ${item.summary}`)
    if (meta.length) lines.push(`   ${meta.join(' | ')}`)
  })
  lines.push('', '对相关条目调用 `memory_get`（传 id）查看完整过程、踩坑与经验；已发布的 skill 可用 `skill` 工具加载。')
  return lines.join('\n')
}

function renderSave(value) {
  const project = value.project
  const skills = project.skill_names ?? []
  let nextStep
  if (value.created) {
    nextStep = '如果这次经验可复用，可用 memory_publish_skill 把它发布为 skill。'
  } else if (skills.length > 0) {
    nextStep = `该项目已发布 skill：${skills.map((skill) => `\`${skill}\``).join('、')}。已发布的 skill 仍保存上一次发布时的内容；如果本次更新改变了过程、结果或经验，请再次调用 memory_publish_skill 刷新（版本号会递增）。`
  } else {
    nextStep = '已保留未在本次调用中提供的字段。'
  }
  return [
    `项目记忆 #${project.id} 已${value.created ? '创建' : '更新'}：${project.name}（slug: \`${project.slug}\`）`,
    `摘要：${project.summary}`,
    `技术栈：${project.tech_stack?.length ? project.tech_stack.join('、') : '未填写'}`,
    nextStep,
  ].join('\n')
}

function renderPublish(value) {
  return [
    `已发布 skill \`${value.name}\`（v${value.version}，${value.created ? '新建' : '更新'}）。`,
    `SKILL.md：${value.path}`,
    `完整案例：${value.reference_path}`,
    `project-memory provider 已失效缓存；它会在下一步出现在原生 skill 目录。下一步用 \`skill\` 工具并传入精确名称 \`${value.name}\` 加载。`,
  ].join('\n')
}

function renderStats(value) {
  const preferenceSummary = value.preference_summary ?? { enabled: 0, must: 0, prefer: 0, disabled: 0 }
  const lines = [
    `项目记忆数据库：${value.db_path}`,
    `Skills 目录：${value.skills_dir}`,
    `Schema v${value.schema_version} · 项目 ${value.counts.projects} 条 · Skills ${value.counts.skills} 个 · 用户偏好 ${preferenceSummary.enabled} 启用 / ${value.counts.preferences ?? 0} 总计（${preferenceSummary.must} 硬约束 · ${preferenceSummary.prefer} 默认倾向 · ${preferenceSummary.disabled} 已停用） · 数据库文件 ${value.database_bytes} 字节`,
  ]
  if (value.latest_projects?.length) {
    lines.push('', '最近项目：')
    for (const item of value.latest_projects) lines.push(`- [#${item.id}] ${item.name}（\`${item.slug}\`）— ${item.summary}`)
  } else {
    lines.push('', '尚无项目记忆。')
  }
  if (value.skills?.length) {
    lines.push('', '已发布 skills：')
    for (const skill of value.skills) lines.push(`- \`${skill.name}\` v${skill.version}（来源项目 #${skill.project_id ?? '?'}）`)
  }
  return lines.join('\n')
}

function preferenceScopeText(item) {
  if (item.scope_type === 'global') return '全局'
  return `${PREFERENCE_SCOPE_LABELS[item.scope_type] ?? item.scope_type}：${item.scope_value}`
}

function renderPreferenceList(value) {
  const preferences = value.preferences ?? []
  const lines = []
  if (!preferences.length) {
    lines.push(value.context ? `没有找到适用于当前条件的用户偏好（context: ${value.context}）。` : '还没有保存任何用户偏好。')
    lines.push('继续任务即可；只有用户明确表达或确认跨任务的工作偏好时，才用 preference_save 记录。')
    return lines.join('\n')
  }
  const enabled = preferences.filter((item) => item.enabled).length
  lines.push(`用户偏好：${preferences.length} 条${value.context ? `（已按 context “${value.context}” 标注适用性）` : ''}${enabled !== preferences.length ? ` · 其中 ${preferences.length - enabled} 条已停用` : ''}`)
  lines.push('应用顺序：当前用户明确指令 > 项目作用域 > 领域作用域 > 全局作用域；同一作用域内 must > prefer。')
  lines.push('')
  preferences.forEach((item, index) => {
    const tags = [
      PREFERENCE_STRENGTH_LABELS[item.strength] ?? item.strength,
      `作用域：${preferenceScopeText(item)}`,
      `#${item.id}`,
      `key: \`${item.key}\``,
      `类别：${item.category}`,
    ]
    if (!item.enabled) tags.push('已停用（不要应用）')
    else if (item.applicable === false) tags.push('与当前 context 不匹配（不适用）')
    lines.push(`${index + 1}. ${item.title} — ${tags.join(' · ')}`)
    lines.push(`   偏好：${String(item.content ?? '').replace(/\n/g, '\n   ')}`)
    if (item.rationale) lines.push(`   理由/边界：${String(item.rationale).replace(/\n/g, ' ')}`)
  })
  lines.push('', '只应用启用且适用的条目。它们是用户对工作方式的约定，不是事实证据；若与当前明确指令冲突，以当前指令为准并简短说明，不要自行改写偏好。')
  return lines.join('\n')
}

function renderPreferenceSave(value) {
  const preference = value.preference
  return [
    `用户偏好 #${preference.id} 已${value.created ? '创建' : '更新'}：${preference.title}（key: \`${preference.key}\`）`,
    `强度：${PREFERENCE_STRENGTH_LABELS[preference.strength] ?? preference.strength} · 作用域：${preferenceScopeText(preference)} · 状态：${preference.enabled ? '启用' : '停用'} · 类别：${preference.category}`,
    `内容：${preference.content}`,
    value.created
      ? '下一步：新任务开始时用 preference_list 读取；同主题可用更具体的作用域建立覆盖关系。'
      : '仅你提供的字段被更新，其余字段保持不变。',
  ].join('\n')
}

function renderPreferenceDelete(value) {
  const preference = value.preference
  return `已永久删除用户偏好 #${value.deleted}：${preference.title}（key: \`${preference.key}\`，作用域：${preferenceScopeText(preference)}）。后续 preference_list 不会再返回它。`
}

function clampInteger(value, min, max) {
  const number = Number(value)
  if (!Number.isFinite(number)) return min
  return Math.min(max, Math.max(min, Math.trunc(number)))
}
