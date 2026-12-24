# My Agent · DSH 项目记忆

本目录是给 DeepSeek Harness（DSH）使用的个人智能体工作流底座。DSH 侧只安装一个合并后的 Host-only 插件 **`@local/dsh-agent`（Agent 智能体）**，统一提供 **SQLite 项目记忆 + 用户偏好 + 动态 skill 发布** 与 **agent仪表盘 所需的实时桥接、指令下发、Agent Leader 数据和 Leader Skill 动态装载**；桌面侧为 **agent仪表盘**（含可缩放/平移的 Agent Leader 协作画布与上下文/任务视图）。

## 目录

| 路径 | 作用 |
| --- | --- |
| `plugins/dsh-agent/` | **唯一的 DSH 插件包**：合并项目记忆（8 个工具、提示段、SQLite、skill provider）与实时桥接（HTTP + SSE、Agent Leader、Leader Skill 装载） |
| `plugins/dsh-agent/README.md` | 合并插件的架构、配置、工具/桥接协议、迁移与测试说明 |
| `AgentDashboard.exe` | **agent仪表盘**桌面软件（单文件 Windows 可执行程序），可视化维护项目记忆、用户偏好与 Skills，并承载后续新增功能 |
| `memory-studio/` | agent仪表盘源代码目录（沿用旧目录名以兼容已有路径；Python + Flask + pywebview + 原生 HTML/CSS/JS）、测试与打包说明 |
| `memory/project-memory.sqlite3` | 运行时数据库：项目经历、过程、技术栈、踩坑、经验、用户偏好、skill 索引 |
| `memory/dsh-bridge.json` | DSH 桥接运行时发现文件（回环端口与临时令牌，由 agent-bridge 自动生成，已加入 `.gitignore`） |
| `memory/skills/<name>/SKILL.md` | 由记忆发布的可复用 skill（原生 `skill` 工具可直接加载） |
| `memory/skills/<name>/reference.md` | 该 skill 对应的完整项目档案 |
| `skills/leader/SKILL.md` | 工作区自持的 Leader Skill：不放入 DSH 自动扫描目录，由 agent仪表盘 的 Agent Leader 面板按需读取并注入当前会话 |
| `skills/worker/SKILL.md` | 工作区自持的 Worker Skill：不放入 DSH 自动扫描目录；由合并插件在创建子智能体时自动加载到该子智能体的 Agent scope 与系统提示段 |

## 当前状态

- `@local/dsh-agent` v1.5.0 已安装到当前 `desktop` profile，`application=applied`，是 profile 中唯一的本地插件 bundle；原先的 `@local/dsh-project-memory` 与 `@local/dsh-agent-bridge` 两个 bundle 已移除。合并插件在一个 Host 上下文中同时提供 10 个工具（6 个 `memory_*` + 3 个用户偏好工具 + `report_agent_status`）、`project-memory:guidance` 与 `local-agent:status-guidance` 提示段、skill provider、监听 `127.0.0.1` 随机端口的实时桥接（通过 `memory/dsh-bridge.json` 与 agent仪表盘 建立 SSE 长连接，版本 1.5.0）、子智能体创建时自动加载 `skills/worker/SKILL.md` 的 Worker Skill 注入器、普通会话空闲上下文超过 60% 时自动调用 DSH 原生 compaction 的上下文整理器，以及把 DSH 普通提问桥接到仪表盘的提问桥接。项目记忆发布的 Skill 标记为 `modelInvocable: false`，不再进入 DSH 默认 Skill 目录；模型先读记忆，再用 `memory_load_skill` 按需注入相关方法。全局 `project-memory:guidance` 明确要求：旧记忆与 Skill 只作思路参考，必须结合当前问题具体分析、核对差异并验证，不能照搬结论。
- 真实 DSH 运行时已验证：实时读取全部可见会话，通过桥接新建会话并发送提示词收到模型回复“DSH 桥接测试通过。”；读取真实会话的 Agent Leader 数据，包含子智能体目录（例如 `ux-review`）、上下文投影（Token 占用与窗口比例）、启用插件、轮次统计与后台任务。agent仪表盘 的浏览器端到端验证覆盖 DSH 视图、Agent Leader 画布与上下文/插件/目标/任务渲染、双击进入面板、返回与自动轮询；v0.5.1 另外在 Edge headless（44 项检查）与真实 WebView2（11 项检查）上验证 Ctrl + 滚轮缩放、指针焦点、缩放边界、工具栏、拖动平移、自动刷新保留缩放与页面默认缩放拦截。v0.5.2 在真实 DSH 空闲测试会话上验证 Leader Skill 动态装载：按钮读取 `skills/leader/SKILL.md`，仅向当前会话的 Agent scope 注册 runtime skill 并发送 `/leader` 注入；助手随后按 skill 要求先追问核心问题、不擅自猜测规划；打包后的真实 WebView2 完成 9 项 UI 与注入验证。v0.6.0 在真实 DSH 上通过 13 项 UI 验证：DSH 会话列表排除子智能体会话；新建会话弹窗列出 7 个工作区与 9 个已保存模式（含用户自定义），选择工作区和 `minimal` 模式创建后自动打开该会话 Agent Leader；Leader 需求输入框经桥接发送后助手实际回复，且输入框清空并显示反馈。v0.6.1 的回归在真实 DSH 上确认会话列表与桥接快照一致（11 条普通非空白未归档会话），DSH 实时与 Leader 页面均无刷新按钮，后台自动轮询与页面可见性恢复时立即同步。v0.7.0 在真实 DSH 测试会话上验证：`report_agent_status` 声明出现在会话卡片与 Leader；测试会话调用 `ask_user_question` 后待答问题出现在仪表盘，从页面选择“取消”提交后提问卡片消失，测试会话实际回复“收到你的选择：取消。”；加载 Leader Skill 自动开启 Team，测试 Leader 成功创建 Goal 与团队任务 `task-1` 并完成，Agent Leader 面板显示目标、任务、当前状态且仍无刷新按钮。
- 合并插件 `@local/dsh-agent` 的 44 项 `node:test` 通过（原项目记忆 12 项 + 原桥接 12 项 + 1 项合并接线测试 + 2 项 Worker 自动装载测试 + 1 项会话可见性过滤测试 + 6 项空闲自动压缩测试 + 5 项提问桥接测试 + 2 项状态声明测试 + 3 项桥接集成/对话测试）；agent仪表盘 24 项 Python `unittest` 通过。测试均使用临时目录/隔离数据，不触碰生产记忆库。
- 项目记忆与已发布 Skill 会持续变化，具体列表以桌面端或 `memory_stats` 为准。规则已更新为“收尾复盘 + 自主判断是否沉淀 + 方法论优先”；现有 Skill 的执行协议已同步为：是否保存记忆、是否发布 Skill 由 agent 复盘后独立判断，用户明确要求不保存/不发布时不调用保存或发布工具。
- **agent仪表盘 v0.7.0**已打包为 `AgentDashboard.exe`，并完成 23 项 Python 数据层/API 测试与真实浏览器端到端验证（项目记忆、质量门、Skill、技术栈、偏好、备份、DSH 实时指令、新建会话弹窗、Agent Leader 画布/详情/需求发送、提问卡片与回答、Agent 当前状态、Goal/团队任务展示等）。

## agent仪表盘

双击根目录的 `AgentDashboard.exe`（或桌面的 `agent仪表盘` 快捷方式）即可打开原生桌面窗口（pywebview + WebView2），或运行 `memory-studio\start.bat` 使用源码启动。**后续新增功能都统一加在这个 agent仪表盘应用内**；源码目录仍沿用 `memory-studio` 以兼容已有脚本与路径。桌面端直接读写同一份 SQLite 与 `memory\skills\`：

- **总览**：项目数、Skill 数、生效偏好数、领域分布、最近项目、生效偏好预览、数据库大小、质量门状态、一键备份。
- **项目记忆**：搜索、按状态/领域/Skill 筛选、查看完整档案、新建/编辑/删除；`completed` 记忆强制执行质量门。
- **用户偏好**：独立视图管理跨任务的工作方式；支持分类、强度（`must` 硬约束 / `prefer` 默认倾向）、作用域（全局 / 领域 / 项目）、搜索筛选、新建/编辑/启停/删除；Agent 在任务开始前读取，并在**每个项目交谈中主动发现、询问确认、动态补录**新偏好（明确规则直接记录，纠正或推测出的偏好先确认再保存）。
- **技术栈熟练度**：独立视图汇总各项目 `tech_stack`，自动规范化合并组合项与版本号，按“完成项目 + 关联 Skill”的证据计算指数、等级和星级，并可下钻到项目证据。
- **Skills**：网格浏览、三视图查看（可复用方法 / 完整项目案例 / SKILL.md 正文）、按质量门编辑并重新发布、删除、打开目录。
- **DSH 实时**：侧栏实时显示 DSH 连接状态；独立视图列出运行中 / 空闲在线 / 未激活会话（**与 DSH 侧栏默认可见列表对齐：自动排除子智能体、side、空白草稿与被归档的会话**），显示当前轮次与工具、最近输入输出、实时活动流；每个会话优先显示 Agent 通过 `report_agent_status` 声明的当前状态。可向指定会话发送排队或引导提示词、执行以 `/` 开头的斜杠指令、停止当前轮次。顶部“新建会话”打开选择弹窗：先选 DSH 工作区，再选 DSH 已保存的全部模式（含用户自定义），创建后自动打开该会话的 Agent Leader 面板。连接由合并插件通过本机回环 SSE 推送，断开后自动重连；页面无手动刷新按钮，数据自动实时同步。
- **DSH 提问桥接**：Agent 在 DSH 中用 `ask_user_question` 提问时，普通问题会同步显示在仪表盘 DSH 实时页和对应 Agent Leader 面板的“等待你的回答”卡片；支持单选、多选、补充文本与跳过（提交空回答）。仪表盘与 DSH 原生 UI 均可回答、先到先得；在仪表盘提交后原 DSH 提问卡片会释放，提问被回答后卡片自动消失，Agent 继续执行。approval / plan-review 等权限审批仍只走 DSH 原生界面。
- **Agent Leader 面板**：在 DSH 实时会话列表中**双击**任意会话进入。左侧画布以固定的 Leader 为中心，子智能体按委派深度环绕排布并用曲线连线，支持多层子智能体、状态着色与悬停详情；**按住 Ctrl 滚动滚轮以鼠标位置为焦点缩放（60%–240%），右上角提供 − / 重置 / + 工具栏，放大后可按住画布拖动平移**；顶部提供“装载 Leader Skill”按钮，按需读取更新后的 `skills/leader/SKILL.md`，动态注入当前 Leader 会话并自动为该会话开启 Agent Teams；右侧顶部提供“向 Leader 提需求”输入框与发送按钮（Ctrl+Enter 发送，空闲排队/运行中引导），Hero 区域与“Agent 当前状态”列表实时显示各 Agent 声明的当前工作状态，其余区域展示上下文窗口占用环形图、Token 构成、每轮上下文输入折线图，以及会话启用的插件、轮次与消息、目标进度、团队任务和后台任务，页面自动实时同步，无手动刷新按钮。Leader Skill 现强制要求调用 `get_goal/create_goal/update_goal`、`team_task_create/list/update` 与 `report_agent_status`，让 Goal 与团队任务板在仪表盘真实可见；被创建的子智能体会自动带上工作区 `skills/worker/SKILL.md` 的 Worker Skill 执行规范。
- **每轮对话输出**：DSH 实时页（当前选中会话）与 Agent Leader 页底部都提供“每轮对话输出”框，按轮次显示用户输入与 Agent 的最终文本回复，保留多行内容并标注轮次状态/时间；自动过滤工具调用、内部推理、压缩标记和 `<system-reminder>`，最多保留最近 30 轮，长文本按上限截断。数据来自 `/api/dsh/conversation`（冷会话只读，不激活 Agent）。
- **空闲自动压缩上下文**：合并插件为每个 DSH Agent 监听 `agent/status` 的空闲变化，在空闲约 700ms 后调用该 Agent 自己的 DSH 原生 `compaction.compactNow()`：普通顶层会话在上下文占模型窗口比例**严格超过 60%**时压缩一次；**子智能体在每轮完成既定任务并进入空闲后，无论当前占比是否达到 60%，都固定自动压缩一次**。同一日志位置（同一轮任务）只尝试一次，下一次新任务产生新历史后才再次触发。压缩期间新到的提示词由 `runMaintenance` 排队接管；`side` 会话不自动整理。阈值/延迟可通过插件配置 `autoCompactThreshold`、`autoCompactDelayMs` 调整，`autoCompactEnabled: false` 可关闭。
- **自动同步**：桌面端改写或删除 `memory\skills\` 中的文件后，合并插件 `@local/dsh-agent` 通过递归文件监听自动失效 provider 缓存，下一步刷新的技能目录即可感知变化。

详细说明、快捷键/配置与开发测试见 [桌面端说明](memory-studio/README.md)。

## Agent 指令（复制给 agent）

下面是可直接放进其他 agent 系统提示或项目说明的操作协议。触发条件由任务阶段决定，不依赖用户使用任何自然语言口令：

1. **开始任务前：读取并在交谈中收集偏好**：调用 `preference_list({ "context": "<当前项目名、slug 或任务领域；未知可省略>" })`。只参考 `enabled` 条目；`must` 为持久硬约束、`prefer` 为默认倾向；作用域优先级 **项目 > 领域 > 全局**，同一作用域内 `must > prefer`。**用户当前明确指令优先于持久偏好**；若冲突，以当前指令为准并简短说明，不擅自改写偏好。每个项目都要保持偏好敏感：若本次任务涉及尚未被现有偏好覆盖的工作方式，可在开始时用一句简短问题邀请用户补充；已有相关偏好或纯执行任务不必重复询问。
2. **开始任务前：项目记忆**：接到新项目、新功能或需要复用历史经验的任务时，在首个执行动作前调用 `memory_search({ "query": "<2–5 个聚焦关键词>" })`；没有明确关键词时调用 `memory_search({})` 查看最近项目。
3. **命中后**：对相关记录调用 `memory_get({ "id": <id> })` 读取完整过程、踩坑与经验；旧记忆只作线索，必须在当前环境验证。
4. **加载 skill**：当任务与 skill 目录中的已发布 skill 描述匹配时，调用 `skill({ "name": "<精确名称>" })`，按返回的 `<skill_instructions>` 执行。
5. **收尾复盘**：完成主体工作后先自行总结：目标是否达成、验证证据是什么、哪些方法/坑点/取舍可迁移；不要机械复述过程。
6. **自主判断是否保存记忆**：由 agent 判断本次是否形成值得长期保留的项目经历。只有确有沉淀价值、且用户没有要求本轮不写入记忆时，才调用 `memory_save({ "name": "...", "summary": "<1–2 句话>", "domain": "...", "tech_stack": [], "process": "...", "solution": "...", "outcome": "...", "pitfalls": [], "lessons": "...", "files": [] })`；更新已有记录时传 `id`。`tech_stack` 使用稳定、可聚合的技术名（如 `SQLite`、`Python`、`Flask`、`Frida`），版本写在括号里。普通问答、一次性操作、没有新信息，或用户明确说不要保存时，不调用 `memory_save`，在回复中用一两句话说明复盘结论即可。
7. **自主判断是否发布 skill**：由 agent 判断本次经验是否值得做成 Skill——必须可复验、可迁移、能指导至少两个未来任务、与现有 Skill 不重复、不含敏感/一次性信息，且用户没有要求本轮不发布；只有全部通过，才整理方法论并调用 `memory_publish_skill({ "project_id": <id>, "name": "<kebab-case>", "description": "...", "when_to_use": "...", "instructions": "<整理后的方法论正文>", "reuse_check": true })`。没有新方法论或用户说不要发布时，不发布，也不要为了走流程硬造 Skill。
8. **质量门（若决定沉淀）**：记忆方面，只在项目完成并验证或形成明确交付的里程碑时保存，先 `memory_search` 查重，同一项目传 `id` 更新；新建 `completed` 记录必须同时有分类（`domain` 或 `tags`）、方法（`process` 或 `solution`）、证据/学习（`outcome` 或 `lessons`）；不得保存草稿、原始日志、一次性问答、未验证猜测、密码/token/密钥。Skill 方面，方法论优先，不写项目流水账、过程复述或单次结果；正文提炼判断依据、取舍标准、成熟方案比较、可复用路径、隐藏坑点与验收方法——产品/桌面类覆盖功能设计、审美设计、用户偏好取舍、成熟技术方案比较；逆向/调试类覆盖已实现调试方法、脚本与命令路径、隐藏坑点、本机工具链性能与限制、同领域成熟路径。正文不得含密码/token/账号/设备/订单等敏感或一次性标识；厂商/设备限定方法要写清边界；名称描述方法而非项目；已有同类方法时更新原 Skill。
9. **项目进行中：动态发现偏好**：每个项目交谈都留意工作方式信号。用户明确说“以后都…”“默认…”“不要再…”“记住…”时，直接调用 `preference_save` 保存；用户纠正、否决、反复选择或称赞某类输出，但尚未说以后都要时，先用一句简短问题确认（说明建议记录的 `title` / `content` 与作用域，例如“要我把‘…’记为以后默认偏好吗，还是只用于这次？”），用户明确同意后才保存；“这次先…”只照做，不保存。每次只问一个聚焦问题，不打断任务；用户拒绝或要求不要再问时遵从。
10. **收尾补录与冲突处理**：项目收尾时，如果交谈中仍有 1–3 条可复用但未确认的候选偏好，用一句话集中询问是否记住，用户选哪条记哪条；没有候选或用户已拒绝时不提问。保存前先 `preference_list` 查重；同主题已有条目传 `id` 更新；与现有偏好冲突时先说明并询问是更新、停用旧条目还是仅本次例外，不静默覆盖。Agent 记录的新建偏好用 `source: "agent"`，`evidence` 写简短依据，不粘贴整段聊天。
11. **偏好保存质量门**：只有用户明确表达或回答确认后才调用 `preference_save`，并必须传 `user_confirmed: true`（推断但未确认的候选不得保存）。`content` 要清楚可执行；仅用户明确的持久硬约束设 `strength: "must"`，其余默认 `"prefer"`；非全局偏好必须填 `scope_type` 与 `scope_value`。不保存一次性细节、临时决定、猜测、密码/token/密钥、账号隐私或敏感个人特征；用户要求本轮不要保存偏好时遵从。
12. **停用、删除偏好**：用户只是暂时不想用时，用 `preference_save({ "id": <id>, "enabled": false, "user_confirmed": true })` 停用；只有用户明确要求忘记或删除时才调用 `preference_delete({ "id": <id>, "user_confirmed": true })`，删除不可恢复。保存、更新、停用或删除后简短告知用户。
13. **禁止**：不得伪造历史项目或工具结果；无法调用工具时明确报告；未实际调用不得声称已保存或已发布。决定不写入记忆或不发布 Skill 时，说明复盘结论与理由即可。

已发布 skill 通过插件的 skill provider 自动进入原生 skill 目录，其正文开头同样带有 `## Agent 执行指令（必须遵守）`，写明调用顺序、复盘判断与质量门要求。

## 快速检查

```powershell
cd D:\My_agent\plugins\dsh-agent
node --test test/*.test.js

cd D:\My_agent\memory-studio
python -X utf8 -m unittest discover -s tests -t . -v
```

插件安装、工具 schema、桥接协议与从旧双插件迁移的说明详见 [Agent 智能体插件说明](plugins/dsh-agent/README.md)。
