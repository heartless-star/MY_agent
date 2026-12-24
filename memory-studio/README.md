# agent仪表盘 · Agent Dashboard

一个本地优先的可视化桌面应用，用来管理 DSH 的项目记忆（SQLite）、用户偏好（SQLite）与已发布 Skills（Markdown），并实时查看 DSH 运行状态、向指定会话下发指令。它直接复用合并后的唯一 DSH 插件 `@local/dsh-agent`（Agent 智能体）的数据库、质量门、skill 文件格式与桥接协议——原先的 `@local/dsh-project-memory` 与 `@local/dsh-agent-bridge` 已合并进该插件。

应用现已更名为 **agent仪表盘**，定位为后续所有 Agent 管理能力的统一桌面入口；源码目录仍沿用 `memory-studio`、数据库文件仍沿用 `project-memory.sqlite3`，以保持与既有脚本和历史数据的兼容。

当前版本：**v0.8.0**。

![总览](docs/screenshots/dashboard.png)

![DSH 实时](docs/screenshots/dsh.png)

![DSH 实时 · 深色](docs/screenshots/dsh-dark.png)

![DSH 实时动态](docs/screenshots/dsh-activity.png)

![新建 DSH 会话](docs/screenshots/dsh-new-session.png)

![Agent Leader 面板](docs/screenshots/agent-leader.png)

![Agent Leader 向 Leader 提需求](docs/screenshots/agent-leader-composer.png)

![Agent Leader 装载 Leader Skill](docs/screenshots/agent-leader-skill.png)

![Agent Leader 面板 · 深色](docs/screenshots/agent-leader-dark.png)

![Agent Leader 画布缩放](docs/screenshots/agent-leader-zoom.png)

![Agent Leader 面板 · 会话执行信息](docs/screenshots/agent-leader-details.png)

## 功能

- **总览 Dashboard**：项目记忆数、已发布 Skill 数、生效偏好数、领域分布、数据库占用、最近更新项目、已发布 Skill 列表、生效偏好预览、存储位置；一键备份 SQLite。
- **DSH 实时**：
  - 侧栏显示 DSH 桥接实时连接状态和运行中的会话数；独立“DSH 实时”视图展示连接横幅、运行中 / 空闲在线 / 未激活会话数、最近动态条数。
  - 会话列表区分运行中、空闲在线与未激活（冷会话），每条显示标题、会话 ID、工作目录、轮次、最近动态与当前工具；**与 DSH 侧栏默认可见列表对齐：自动排除子智能体、side、空白草稿与已归档会话及其活动事件**，子智能体只出现在对应 Leader 的画布中；**单击选为指令目标，双击进入 Agent Leader 面板**；详情卡也提供“Leader 面板”按钮。每个会话优先显示 Agent 声明的当前状态（`declaredStatus`），详情卡中完整显示阶段、状态文本、补充说明与声明时间。
  - 详情卡展示当前工作目录、轮次/步骤、最近助手输出、最近用户输入、最近错误与当前工具；实时动态按时间倒序显示轮次开始/结束、用户输入、助手输出、工具调用/返回、斜杠指令与运行错误。
  - 指令区可向指定会话发送提示词，支持 **排队**（下一轮，不打断当前轮次）与 **引导**（在最近步骤边界插入）；以 `/` 开头时作为 DSH 斜杠指令直接执行，不发给模型；支持 Ctrl+Enter 发送。
  - 顶部“新建会话”打开选择弹窗：先选 DSH 已保存的工作区（显示工作目录、缺失目录不可选），再选 DSH 的全部 Agent 预设模式（内置 + 用户自定义，标记默认/不可用），创建时把 `workspace_id` 与 `agent_preset` 交给合并插件校验后创建，成功后自动打开新会话的 Agent Leader 面板。
  - **提问桥接**：Agent 在 DSH 中调用 `ask_user_question` 时，普通问题会显示为“等待你的回答”卡片（单选、多选、自定义/补充文本，支持跳过）；可在仪表盘提交答案，也可继续在 DSH 原生 UI 回答，先到先得。仪表盘回答后原 DSH 卡片会释放，问题解决后仪表盘卡片自动消失。approval / plan-review 等权限审批仍只走 DSH 原生界面。
  - 支持“停止当前轮次”（二次确认；只中止当前活动轮次，不清空排队输入，不删除历史；未激活会话不显示停止操作）。
  - DSH 侧通过 SSE 推送状态快照，桌面端后台订阅并在断开后自动重连；桥接令牌只在桌面端后端与 `memory/dsh-bridge.json` 之间流转，浏览器端只能调用带 `X-App-Token` 的本地代理接口，拿不到桥接令牌。
- **Agent Leader 面板**：
  - 从 DSH 实时会话列表双击会话（或点击详情卡的“Leader 面板”）进入；顶部操作区只保留返回与装载 Leader Skill，页面每秒随 DSH 报告自动实时同步，没有手动刷新按钮。
  - **智能体协作画布**：SVG 画布以固定的 Leader 节点为圆心（相对画布中心约 50% / 49%），一个节点代表一个智能体；子智能体从 `ctx.subagents.listDescendants()` 读取，按委派深度分环、用曲线的委派关系连线连接到父节点，支持多层子智能体、运行中 / 空闲在线 / 未激活状态着色和悬停详情（名称、路径、模式、状态、会话 ID）。无子智能体时仍显示固定 Leader 与空态说明。
  - **画布操作**：在画布上按 **Ctrl + 滚轮** 以鼠标所在位置为焦点缩放（60%–240%，会阻止浏览器默认页面缩放）；右上角工具栏提供 `−` / 缩放百分比重置 / `+`，放大后按住画布拖动即可平移，平移范围有边界约束；普通滚轮不拦截，仍用于滚动页面。实时轮询导致重渲染时保留当前缩放与平移，重新进入面板或切换会话时恢复 100% 居中。
  - **动态装载 Leader Skill**：顶部操作区的“装载 Leader Skill”按钮读取工作区文件 `skills/leader/SKILL.md`（不放入 DSH 自动扫描的技能目录，不会出现在原生技能目录中）。点击后桥接先通过 `agentTeams.setEnabled(agent, true)` 为当前 Leader 会话开启 Team（使 `team_task_create/list/get/update` 可用），再把该文件作为 runtime skill 注册到当前 Leader 会话的 Agent scope，并向该会话发送 `/leader` 技能调用手势与简短说明；DSH 原生 `agent/pre-step` 会把完整 skill 正文作为本次指令上下文注入。运行中的会话使用 `steer`（最近步骤边界生效），空闲会话使用 `queue`（下一轮生效）；已装载后按钮变为“重新装载”，重新读取最新文件并再次注入。面板显示已装载徽标、成功/失败横幅与文件路径；按钮只读取固定配置路径，不接受任意文件路径。更新后的 Leader Skill 强制要求维护 Goal、团队任务板与 `report_agent_status`，确保仪表盘能看到目标、任务与当前状态。
  - **向 Leader 提需求**：右侧顶部提供需求输入框与“发送需求”按钮，支持 Ctrl+Enter 发送；Leader 空闲时使用排队模式，运行中时使用引导模式（最近步骤边界送达）。发送中禁用输入和按钮、保留草稿；成功清空并显示反馈，失败保留草稿并显示可读错误。输入内容最多 20000 字符。
  - **右侧上下文与图表**：上下文环形占用图（`ctx.tokenMeter.contextPressure()` 的 `pressureTokens / contextWindow`，无投影时回退到 `measure()` 表面估算）、已使用 / 窗口 / 剩余 / 会话累计 Token、最近一次调用的输入 / 缓存 / 输出 / 推理构成条，以及最近 12 轮的“每轮上下文输入（含缓存）”面积折线图（来自会话日志中的 `assistant/message.usage`）。
  - **会话执行信息**：会话启用的插件（`ctx.agentPresets.inspectCompositions()` 或 `compositionInventory()`，显示预设与插件模块清单）、轮次与消息统计（当前轮次、完成/开始、工具调用、用户/助手消息、最近结束原因）、Agent 当前状态（Leader 与子智能体声明的状态列表，以及 Leader Hero 的当前状态横幅）、目标（`ctx.goals.get()` 的目标、阶段、轮次预算、自动推进与受阻原因）、团队任务（`ctx.agentTeams.listTasks()`，未启用时说明）、后台任务（`ctx.jobs.list()`，运行中优先、最近 8 条）。部分数据不可用时在卡片底部显示可读提示，不影响其余面板。
- **用户偏好**：
  - 独立“用户偏好”视图，管理跨任务的工作方式：回复语言、语气、审美、技术默认、输出格式与协作边界；数据存于同一 SQLite 的 `preferences` 表，不混入项目记忆。
  - 支持分类（沟通与表达 / 审美与设计 / 技术与工具 / 工作方式 / 质量与验证 / 边界与隐私 / 其他或自定义）、约束强度（`must` 硬约束 / `prefer` 默认倾向）、作用域（全局 / 领域 / 项目）与启停状态；同一 `key` 可在不同作用域建立更具体的覆盖项。
  - 卡片网格支持搜索名称、内容、理由、key，按分类 / 作用域 / 强度 / 状态筛选；支持新建、编辑、启停（不删除）、永久删除（二次确认）。
  - 表单明确质量门：只记录用户明确表达或确认的跨任务工作偏好，不写一次性细节、猜测或密码/token/密钥；非全局偏好必须填写作用域取值，新建时自动生成稳定 key。
  - Agent 通过 `preference_list` 在工作前读取启用项，按 **当前明确指令 > 项目 > 领域 > 全局**、同一作用域 `must > prefer` 参考；`context` 可标注适用性。更重要的是，Agent 会在**每个项目交谈中主动发现新偏好**：明确规则直接记录；从纠正、反复选择或你的偏好表达中推测出的候选，先用一句简短问题确认，得到同意后再记录。总览页展示生效偏好数量与预览，并显示“当前指令优先”的规则。
- **项目记忆**：
  - 搜索名称、技术栈、过程、经验（中文二元组 + 英文词加权，不依赖 FTS5 分词）；
  - 按状态（已完成 / 进行中 / 已暂停）、领域、是否已发布 Skill 筛选，按最近更新 / 名称 / 最早更新排序；
  - 列表 + 详情双栏阅读：摘要、问题约束、过程与架构、关键设计、结果验证、踩坑、可复用经验、关键文件、关联 Skills；
  - 新建 / 编辑 / 删除，删除有二次确认，并提示关联 Skill 会变为“未关联项目”而不是被删除。
- **技术栈熟练度**：
  - 独立“技术栈”视图，汇总所有项目记忆的 `tech_stack`；自动拆分组合项、去掉版本号并按规范化名称合并（如 `Python 3.11` → `Python`、`SQLite WAL` → `SQLite`、括号内工具列表逐项计入）。
  - 每个技术展示熟练度指数、等级（熟练 / 熟悉 / 实践中）、星级、使用项目数、已完成项目数、关联已发布 Skill 数、项目证据与最近使用时间；支持搜索、按等级筛选、按熟练度/项目数/名称排序。
  - 熟练度不靠自评：`指数 = 完成项目×2 + 进行中×1 + 已暂停×0.5 + 关联已发布 Skill×2`；`熟练 ≥8`、`熟悉 4–7.5`、`实践中 1–3.5`，`≥12` 为五星。总览页也提供 Top 技术栈熟练度卡片。

![技术栈熟练度](docs/screenshots/tech-stack.png)

![用户偏好](docs/screenshots/preferences.png)

![用户偏好 · 深色](docs/screenshots/preferences-dark.png)

- **Skills**：
  - 卡片网格 + 三层查看：**可复用方法**、**完整项目案例**（`reference.md`）、**SKILL.md 正文**（含自动注入的 `Agent 执行指令`）；
  - 按质量门编辑并重新发布：必须填写来源项目、kebab-case 名称、路由描述、`when_to_use`、≥80 字符整理后的 `instructions`，并显式勾选复用检查；
  - 删除 Skill 同时清理数据库记录与受管文件夹（有二次确认）；未标记 `managed_by` 的手写目录拒绝覆盖/删除；
  - 打开 Skill 目录、打开数据目录。
- **质量门（与 DSH 插件一致）**：
  - 新建 `completed` 记忆或从 `active` 转为 `completed` 时，必须同时有：分类（`domain` 或 `tags`）、方法（`process` 或 `solution`）、证据/学习（`outcome` 或 `lessons`）；
  - 用户偏好：同一作用域内 `key` 唯一；`title`、`content` 必填；`strength`、`scope_type`、`source` 只能取枚举值；非全局作用域必须填 `scope_value`，全局作用域不得填；`enabled` 必须是布尔值；所有文本长度上限在服务端校验；
  - Skill 不再从项目记录自动拼接，必须提交整理后的方法论正文并设置 `reuse_check=true`；正文强调可迁移的指导性方法论，而不是项目流水账：产品/桌面类覆盖功能设计、审美设计、用户偏好取舍、成熟方案比较；逆向/调试类覆盖已实现调试方法、脚本与命令路径、隐藏坑点、本机工具链性能与限制、成熟路径；
  - 数据库中的字段长度、数组上限、slug、skill 名称与同名冲突均在服务端校验，前端只做体验优化。
- **体验**：深色 / 浅色主题（持久化）、Toast 反馈、错误横幅、删除确认、ESC 关闭弹窗、中文界面、本地单文件可执行程序。

![项目详情](docs/screenshots/project-detail.png)

![Skill 查看](docs/screenshots/skill-viewer.png)

## 启动方式

### 1. 推荐：直接运行打包好的 exe

双击 `D:\My_agent\AgentDashboard.exe`（或桌面快捷方式 `agent仪表盘`）。也可以直接运行：

```powershell
D:\My_agent\AgentDashboard.exe
```

单文件 exe 约 35 MB，使用系统自带的 WebView2 渲染窗口（本机已随 Edge 安装）。首次启动会把窗口偏好保存在 `%LOCALAPPDATA%\AgentDashboard\webview`。

### 2. 源码启动

```powershell
cd D:\My_agent\memory-studio
python -X utf8 app.py
```

或双击 `start.bat`（优先 `pythonw` 启动，无控制台窗口）。依赖见 `requirements.txt`（Flask、pywebview；PyInstaller 与 Pillow 仅打包/生成图标时需要）。

### 3. 仅启动本地 HTTP 服务（开发 / 调试）

```powershell
python -X utf8 app.py --web-only --port 5090
```

打开终端中打印的本地 URL。默认只监听 `127.0.0.1`，所有 `/api/*` 请求需要页面内嵌的随机 `X-App-Token`，防止其他本地网页直接调用写接口。

## 数据位置与自动定位

默认数据库与 Skill 目录继承自主插件：

| 内容 | 默认路径 |
| --- | --- |
| SQLite 数据库 | `<workspace>\memory\project-memory.sqlite3` |
| Skill 目录 | `<workspace>\memory\skills` |
| 自动备份 | `<数据库目录>\backups\project-memory-YYYYMMDD-HHMMSS.sqlite3` |
| DSH 桥接发现文件 | `<数据库目录>\dsh-bridge.json`（由 DSH 插件生成，含回环端口与临时令牌） |

`app.py` 会从可执行文件目录（或源码目录）向上最多 4 层查找 `memory\project-memory.sqlite3`；因此把 exe 放在 `D:\My_agent`、`memory-studio\dist` 或 `memory-studio` 下都能找到当前工作区的数据。也可显式指定：

```powershell
AgentDashboard.exe --db "D:\My_agent\memory\project-memory.sqlite3" --skills-dir "D:\My_agent\memory\skills"
```

其他参数：`--port 5090` 指定端口（默认 0 自动选择）；`--web-only` 不打开桌面窗口；`--dsh-discovery <path>` 指定桥接发现文件（默认数据库同级 `dsh-bridge.json`）。

### 与 DSH 实时协作

- 桌面端写 SQLite 使用 WAL、`busy_timeout=5000` 与写后 `wal_checkpoint(PASSIVE)`，可与运行中的 DSH 插件并发读写。
- DSH 插件新增递归 `fs.watch` 监听 `skillsDir`（160ms 防抖）：桌面端创建/编辑/删除 Skill 文件后，provider 自动失效缓存，原生 skill 目录在下一模型步骤刷新，无需重启 DSH。
- 如果当前 DSH 会话加载的还是未包含监听逻辑的旧插件实例，在 Plugins 页把 `project-memory` 重新启用/重载一次即可。
- 桌面端编辑项目记忆后，若要刷新已有 Skill 的 `reference.md`，请点击“编辑并发布”重新保存该 Skill（与插件 `memory_save` 后的提示一致）。
- 用户偏好与项目记忆、Skill 共用同一个数据库连接策略（WAL + busy_timeout）；桌面端修改后，Agent 下一次调用 `preference_list` 即可读到最新内容，无需重启 DSH。插件实例需已加载包含偏好工具的新版本（重载 `include:project-memory` 后生效）。

### DSH 实时视图（agent-bridge）

实时状态与指令通道由合并插件 `@local/dsh-agent`（Agent 智能体）提供，安装后随 DSH 启动自动运行，不需要手动启动端口。插件只监听 `127.0.0.1` 的随机端口，把端口与每次启动随机的令牌写入 `memory/dsh-bridge.json`（已在 `.gitignore` 中忽略）；桌面端启动后读取该文件，建立后台 SSE 订阅。DSH 未运行时桌面端显示“等待 DSH 连接”，插件重载或 DSH 重启后自动重连。

- **状态来源**：`ctx.sessionController.list()` 提供会话与标题；`ctx.agents` 提供 Agent 存活与运行状态；`ctx.workspaceRegistry.archivedSessionIds` 提供 DSH 的归档集合（DSH 界面里的“删除会话”在 Host 侧实际是归档，`list()` 仍会返回被归档会话）；`session/event`、`agent/status`、`agent/created`、`agent/disposed`、`agent/error`、`workspace/session-archived`、`workspace/session-unarchiving`、`api-session/added`、`api-session/removed`、`api-session/activity` 事件驱动实时更新。快照与活动流对齐 DSH 侧栏默认可见列表，过滤 `origin: "subagent"` / `"side"`、`blank: true` 的空白会话以及归档集合中的会话与事件（live agent 同样按其 header 过滤）；活动摘要只保留每个会话最近一条活动与全局最多 80 条有界事件，不读取或保存完整模型上下文；`<system-reminder>` 运行上下文不会进入用户动态。
- **可下发动作**（`POST /api/actions`，由 DSH 插件白名单执行）：
  - `prompt`：`{ action:"prompt", session_id, text, mode:"queue"|"steer" }`，调用 `ctx.sessionController.prompt()`，冷会话会由 DSH 自动恢复；
  - `command`：`{ action:"command", session_id, text:"/compact" }`，先解析 Agent，再调用 `ctx.commands.execute()`；
  - `cancel`：`{ action:"cancel", session_id }`，调用 `ctx.sessionController.cancel()`，保留排队输入；
  - `create_session`：`{ action:"create_session", workspace_id?, agent_preset? }`；无参数时使用 DSH 默认工作目录；带 `workspace_id` / `agent_preset` 时先经 `workspaceRegistry.get()` 与 `agentPresets.resolve()` 校验，再调用 `ctx.sessionController.create()`；响应包含 `sessionId`、`agentPreset`、`workspaceId`；
  - `answer_question`：`{ action:"answer_question", question_id, answers:[{id, selected, custom?}] }`，把仪表盘回答交给待答的 DSH 普通提问（pending 时唤醒等待中的工具调用；timed 超时后的 `continued` 问题走 `userQuestions.answer()` 排队回复）；
  - `load_leader_skill`：`{ action:"load_leader_skill", session_id }`，读取工作区 `skills/leader/SKILL.md`，自动开启当前会话 Team，在当前会话 Agent scope 注册 runtime skill，并发送 `/leader` 注入消息；响应包含 `mode`、`teamEnabled`、`skill`（元数据，不含正文）与 `leaderSkill` 装载状态。
- **桌面端代理 API**（需要 `X-App-Token`）：
  - `GET /api/dsh/state`：返回连接状态、上次错误、桥接摘要与最新快照；永远不包含桥接令牌；
  - `GET /api/dsh/leader?session_id=<id>`：代理 DSH 插件 `/api/leader`，返回 Agent Leader 画布节点、上下文图表数据、插件、轮次、目标、团队任务、待答问题（`questions`）、声明状态（`leader.declaredStatus` / `graph.nodes[].declaredStatus`）、后台任务与 `leaderSkill` 状态；冷会话由 DSH 自动恢复后再读取；
  - `GET /api/dsh/session-options`：代理 DSH 插件 `/api/session-options`，返回已保存工作区（含 path/status）与全部模式（含用户自定义、order、default、broken 标记）；
  - `POST /api/dsh/actions`：把上述动作转发给 DSH 桥接；桥接不可达时返回 503，动作被 DSH 拒绝时返回 400 与可读错误。
- **Agent Leader 数据来源**：`ctx.subagents.listDescendants()` 与 `capacityOf()` 读取子智能体树；`ctx.tokenMeter.contextPressure()` / `measure()` 读取上下文计量；`ctx.sessionController.resolveAgent()` 获取实时会话；`ctx.goals.get()`、`ctx.agentTeams.listTasks()`、`ctx.jobs.list()` 读取目标与任务；`ctx.agentPresets` 读取会话预设的插件组合；`user-questions/request` 与本地问题镜像提供待答卡片，`report_agent_status` 工具提供各 Agent 当前声明状态。详细返回结构见合并插件 README。
  - **验证**：除单元测试外，已在真实 DSH 运行时验证读取实时状态、新建会话并发送提示词，收到模型回复；读取真实会话的 Agent Leader 数据（子智能体、上下文投影、插件组合、轮次与后台任务）并完成浏览器端到端验证：双击进入面板、固定中心 Leader 画布、多层子智能体、上下文图表、插件/目标/任务/后台任务、返回与重开、无子智能体空态、深浅主题与滚动时画布吸顶。动态装载在真实 DSH 空闲测试会话上验证：`loaded` 从 `false` 变为 `true`，`userMessages` 增加 2（用户 `/leader` 指令与技能上下文注入），助手按 Leader Skill 要求先追问核心问题再规划。

## 用户偏好说明

用户偏好是跨任务的**工作方式约定**，不是事实证据，也不是项目记忆。Agent 在任务开始前调用 `preference_list` 读取启用条目，并在每个项目交谈中动态补录新偏好；`preference_delete` 仅在用户明确要求忘记时调用。桌面端可以直接维护同一张表，适合用户本人录入、编辑、停用或删除偏好。

### 在项目交谈中动态添加偏好

每个项目都保持偏好敏感，但不会为了收集而打断任务；收集时机与处理方式由以下协议约束（插件系统提示同步更新）：

1. **项目开始时**：Agent 读取启用偏好；如果本次任务将涉及尚未被现有偏好覆盖的主观或可复用选择（语言、语气、审美、技术默认、输出格式、协作边界），可以用一句简短问题邀请用户补充；已有相关偏好或纯执行任务不重复询问。
2. **项目进行中**：关注三类信号——a) 明确规则（“以后都…”“默认…”“不要再…”“记住…”）直接保存；b) 可能的偏好（纠正、否决、反复选择或称赞某类输出，但用户尚未说以后都要）先用一句简短问题确认，说明建议记录的 `title` / `content` 与作用域，例如“要我把‘…’记为以后默认偏好吗，还是只用于这次？”，得到明确同意后才保存；c) 一次性要求（“这次先…”）只照做，不保存。每次只问一个聚焦问题；用户拒绝或要求不要再问时遵从，不反复追问。
3. **项目收尾**：如果交谈中仍有 1–3 条可复用但未确认的候选偏好，用一句话集中询问是否记住，用户选哪条记哪条；没有候选、用户已拒绝或只是普通问答时不提问。
4. **确认门与冲突**：Agent 的 `preference_save` 工具要求 `user_confirmed: true`；未传或为 `false` 会被拒绝，只能表示当前交谈中用户明确表达或回答确认，不能由模型基于猜测设置。保存前先 `preference_list` 查重；同主题已有条目传 `id` 更新；与现有偏好冲突时先说明并询问是更新、停用旧条目还是仅本次例外，不静默覆盖。Agent 新建偏好 `source` 默认 `"agent"`，`evidence` 只写简短依据（如“用户确认：以后默认中文回复”），不贴整段聊天。
5. **内容边界**：只沉淀工作方式；一次性的任务细节、临时决定、猜测、密码/token/密钥、账号隐私、敏感个人特征不保存。`must` 只在用户明确视为持久硬约束时使用，其余用 `prefer`；跨项目通用用 `global`，只在某类任务用 `domain`，只对某项目用 `project`。

桌面端偏好卡片的来源与备注会显示该条是“用户添加”还是“Agent 记录”，以及简短依据，方便用户核对；用户可随时编辑、停用或永久删除。工具层强制 `user_confirmed` 字段，但无法审计对话语义是否真的得到确认，因此仍需 Agent 按上述协议诚实执行。用户当前明确要求临时例外时，Agent 直接照做并说明，不删除偏好，也不需要把“本次例外”存成新偏好。

优先级从高到低：

1. **用户当前明确指令**：任何持久偏好都不能覆盖当前明确要求；若冲突，Agent 以当前指令为准并简短说明，不自行改写偏好。
2. **项目作用域**：`scope_type="project"`，`scope_value` 为项目名、slug 或路径关键词；`preference_list` 传 `context` 时会标注是否适用。
3. **领域作用域**：`scope_type="domain"`，`scope_value` 为任务领域标签（如“桌面应用”“逆向调试”）。
4. **全局作用域**：`scope_type="global"`，适用于所有任务。

同一作用域内 `must`（硬约束）优先于 `prefer`（默认倾向）。同一 `key` 在不同作用域可以并存，用于表达更具体场景的覆盖关系；同一 `(key, scope_type, scope_value)` 不允许重复，更新已有条目必须传 `id`。

偏好字段：`key`（稳定标识，1–64 字符，小写字母/数字/中文/下划线/点/连字符，不能含空格，存储时 ASCII 小写化）、`title`（≤120）、`category`（≤40，默认“其他”）、`content`（≤5000，给 Agent 的明确行为约定）、`rationale`（≤1000，理由与边界）、`strength`（`must` / `prefer`）、`scope_type`（`global` / `domain` / `project`）、`scope_value`（≤120）、`source`（`user` / `agent` / `import`）、`evidence`（≤500，来源备注，不写敏感信息）、`enabled`、`created_at`、`updated_at`。数据库 `PRAGMA user_version = 2`；v1 数据库首次打开自动建 `preferences` 表，已有项目与 Skill 不变。

HTTP API（同样需要 `X-App-Token`）：

- `GET /api/preferences`：列表，支持 `q`、`category`、`scope_type`、`strength`、`enabled=true|false`、`context` 查询参数；
- `POST /api/preferences`：新建，新建桌面端条目 `source` 默认 `user`；重复 `(key, scope)` 返回 400 与已有条目提示；
- `GET /api/preferences/<id>`、`PUT /api/preferences/<id>`、`DELETE /api/preferences/<id>`：读取、局部更新（启停用 `{"enabled": false}`）、永久删除。

## 质量门说明

质量门是沉淀的**底线而不是任务 KPI**：任务收尾时由 agent 自行复盘、总结经验，并独立判断是否值得写入记忆或做成 Skill。普通问答、一次性操作、没有新方法论，或用户明确要求本轮不保存/不发布时，不应调用保存或发布工具，也不要在回复中硬凑 Skill；说明复盘结论即可。以下规则只在决定沉淀时生效。

### 项目记忆

新建 `completed` 项目或把 `active` 更新为 `completed` 时，后端会检查：

1. `domain` 非空，或 `tags` 至少一个；
2. `process` 或 `solution` 至少一个；
3. `outcome` 或 `lessons` 至少一个。

不满足时返回中文 400 错误，界面把错误显示在表单顶部，不写入数据库。`active` / `paused` 允许仅 `name + summary`，用于记录明确交付的阶段里程碑。

### Skill 发布

`POST /api/skills` 与插件 `memory_publish_skill` 规则一致：

- 必填 `project_id` 或 `project_slug`、`name`、`description`、`when_to_use`、`instructions`、`reuse_check: true`；
- `instructions` 至少 80 字符，数据库只负责结构校验；内容是否去敏、是否适用于多个未来任务、是否按方法命名、是否与现有 Skill 重复，由操作者按界面中的质量门清单人工确认；
- 生成文件：`skills/<name>/SKILL.md`（自动在开头插入 `## Agent 执行指令（必须遵守）`、末尾追加来源）+ `skills/<name>/reference.md`（项目完整档案）；
- 同一项目重复发布递增 `version`；跨项目占用同名 Skill 或替换无数据库索引的受管目录需要勾选“允许覆盖 / 改归属”；未标记 `managed_by: "dsh-project-memory"` 的目录永远拒绝覆盖或删除。

## 测试

后端与 API（23 个 `unittest` 用例，使用临时数据库，不触碰真实数据）：

```powershell
cd D:\My_agent\memory-studio
python -X utf8 -m unittest discover -s tests -t . -v
```

覆盖：schema 初始化与 v1→v2 迁移、completed 质量门、局部更新与同名去重、中文/英文搜索与筛选、Skill 发布门（缺字段/过短/未复用检查）、文件生成与版本递增、冲突与未托管目录保护、删除项目保留并解绑 Skill、技术栈规范化与熟练度评分、用户偏好校验 / 唯一性 / 作用域匹配 / 启停 / 删除 / 统计、备份快照、Flask token 鉴权与完整 CRUD / 技术栈 / 偏好 / 备份 / 打开目录 API；DSH 桥接客户端测试覆盖发现文件校验、SSE 分块推送与重连、令牌不泄漏、指令代理、`leader()` 与 `session_options()` 读取及错误状态，以及桌面端 `/api/dsh/state`、`/api/dsh/actions`、`/api/dsh/leader`、`/api/dsh/session-options` 鉴权与错误映射。

真实浏览器端到端验证（Edge headless + CDP，使用隔离数据副本）：深/浅主题切换、总览、项目列表与详情、搜索、质量门拦截提示、创建记录、编辑、发布 Skill 并查看三种视图、删除 Skill 与项目、二次确认、自动刷新；用户偏好视图额外验证 5 条初始卡片渲染、新建（自动 key / 领域作用域）、编辑为硬约束、停用与侧栏计数、关键词/分类/状态筛选、删除二次确认、总览预览与 1060×700 窄窗口无横向溢出；DSH 视图验证真实桥接实时连接与会话切换，以及演示桥接上的提示词发送、排队/引导、斜杠指令、新建会话、停止轮次确认、深浅主题与活动流滚动；Agent Leader 面板在真实 DSH 数据上验证双击当前会话进入、固定中心 Leader、真实子智能体 `ux-review`、上下文占用、启用插件、轮次与后台任务，并在丰富演示数据上验证 7 节点 / 6 子智能体 / 2 层委派、6 条连线、上下文占用、每轮输入折线图、目标、团队任务、后台任务、无子智能体空态以及深色主题与滚动截图。v0.5.1 的画布交互回归额外通过 44 项检查（Edge headless）：Ctrl + 滚轮以指针为焦点放大 / 缩小、阻止页面默认缩放、普通滚轮不触发画布缩放、工具栏 + / − / 重置、60%–240% 边界、放大后拖动平移与边界、实时重渲染后保留缩放与平移、切换会话重置、空子智能体画布缩放、1060×700 无横向溢出；并在真实 WebView2 与真实 DSH 会话上完成 11 项检查，确认 Ctrl + 滚轮事件被拦截、WebView2 页面缩放级别不变且缩放以节点位置为焦点。v0.5.2 的 Leader Skill 装载回归通过 21 项 Edge headless 检查：进入面板不自动装载、点击后的装载中/禁用态、成功横幅与文件路径、Hero 已装载徽标、按钮变为重新装载、重新装载再次调用、失败可读反馈与按钮恢复、切回已装载会话保持状态、装载后画布缩放与 1060×700 无溢出/不重叠；并在打包后的真实 WebView2 与真实 DSH 空闲会话上完成 9 项检查，确认按钮装入成功、排队模式注入、助手按 Leader Skill 回应且 `loaded` 保持。v0.6.0 在真实 DSH 上完成 13 项端到端检查：会话列表与过滤后的快照一致且不含子智能体会话；新建会话弹窗列出 7 个工作区与 9 个已保存模式（含自定义）；默认选中默认工作区与模式；切换到 `minimal` 创建后自动打开新会话的 Agent Leader 页面，新会话的 `cwd` 与 `presetId` 正确；Leader 需求输入框初始禁用、输入启用并更新字数，发送成功后反馈/清空，Leader 实际回复“收到需求。”。v0.6.1 的回归在真实 DSH 桥接 v1.0.1 上通过 Edge headless 检查：DSH 页面 11 张会话卡片与桥接快照逐项一致且全部为非空白普通会话；DSH 实时与 Agent Leader 页面均无刷新/重新检测/重试按钮；2.3 秒内自动拉取 DSH 状态 2 次、Leader 数据 3 次；打包后的 v0.6.1 通过健康检查、页面版本、静态脚本与桥接连接检查。验证脚本为一次性工具，不随应用分发。

合并后的 Agent 智能体插件测试（44 项）：

```powershell
cd D:\My_agent\plugins\dsh-agent
node --test test/*.test.js
```

共 44 项，覆盖项目记忆（10 个工具、SQLite 检索 / 保存 / 偏好、Skill 发布质量门、迁移、skill provider、文件监听）12 项，活动追踪、HTTP 鉴权与状态、SSE 推送、白名单动作、`/api/leader` 聚合、`/api/session-options`、工作区/模式校验创建、发现文件清理、插件接线与配置，以及 Leader Skill frontmatter 解析、路径/大小校验、per-session runtime 注册、`/leader` 注入、模式与重载文件变更 12 项，1 项合并接线测试（同一插件上下文同时注册 10 个工具、2 个提示段、skill provider 并启动桥接 HTTP），2 项 Worker Skill 自动装载测试（仅对子智能体注入、主/side 会话跳过、去重与释放清理、缺失文件/服务不阻断创建），1 项 DSH 快照可见性过滤测试（子智能体、side、空白、归档会话与事件不进入实时列表；归档集合变化时快照即时跟随，不依赖下一次轮询），6 项空闲自动压缩测试（默认 60%/700ms 配置与边界、普通会话严格超过阈值且仅空闲时压缩、子智能体每轮完成空闲后无论占比都压缩一次且同一轮不重复、side 跳过与缺失 compaction 降级、状态事件接线与在途去重、释放时取消定时器与在途压缩），5 项提问桥接测试（仪表盘回答优先并中止原生 UI 分支、原生回答优先、timed 超时后 continued 可补答、approval/plan-review 与非提问透传、prepend/global 监听与释放），2 项状态声明测试（归一化与边界校验、`report_agent_status` 注册并传递真实 Agent 会话），2 项对话轮次测试，以及 1 项桥接集成测试（待答问题与 declaredStatus 进入快照、`answer_question` 动作与参数校验）。

图标生成（可选）：`web/icon.ico` 与 `web/icon-256.png` 由 Pillow 绘制；SVG 源在 `web/icon.svg`。

## 重新打包

```powershell
cd D:\My_agent\memory-studio
pyinstaller --noconfirm --clean --onefile --windowed --name AgentDashboard `
  --icon "web\icon.ico" --add-data "web;web" `
  --collect-all webview --collect-all pythonnet --collect-all clr_loader `
  --hidden-import flask --hidden-import werkzeug --hidden-import jinja2 app.py
```

产物在 `dist\AgentDashboard.exe`，将其复制到 `D:\My_agent\AgentDashboard.exe` 即可（当前工作区已复制最新版本，桌面快捷方式 `agent仪表盘.lnk` 指向该文件）。

## 项目结构

```text
memory-studio/
  app.py                 # 启动入口：Flask API + pywebview 原生窗口 + 路径定位 + token 校验
  memory_core.py         # 数据层：SQLite、质量门、搜索、Skill 发布/删除/备份
  dsh_bridge.py          # DSH 桥接客户端：发现文件校验、后台 SSE 订阅、状态缓存、动作代理
  web/
    index.html           # 单页应用外壳
    styles.css           # 设计系统（深浅主题、响应式）
    app.js               # 前端逻辑：路由、CRUD、Markdown 渲染、弹窗、Toast
    icon.svg / icon.ico / icon-256.png
  tests/test_memory_core.py
  tests/test_dsh_bridge.py
  docs/screenshots/      # 实机界面截图
  requirements.txt
  start.bat
  dist/AgentDashboard.exe  # 打包产物
```

## 已知边界

- 这是本地单用户桌面应用，不含账号体系与多端同步；所有数据留在本机，包括用户偏好。
- 中文搜索依赖二元组与子串匹配，不含语义向量；适合当前记忆库规模。
- `instructions` 的语义质量（是否真的可迁移、是否泄漏不明显的敏感信息）无法由代码完全判断，需要按质量门人工复核。
- 如果删除项目记忆，其关联 Skill 会变成“未关联项目”但仍保留文件，可在 Skills 页继续维护或删除。
- 极旧版 WebView2 运行时可能导致 pywebview 窗口创建失败；此时应用会自动回退到默认浏览器打开同一本地服务。
- 用户偏好是显式保存的行为约定，不会从对话或项目中自动推断画像；`key` 唯一性、长度、枚举与作用域由后端强制，内容是否确属长期偏好、是否有冲突或包含不明显的敏感信息，仍需录入者或 Agent 按质量门判断。
- DSH 实时视图依赖 DSH 正在运行并已安装、启用合并插件 `@local/dsh-agent`；未启用时只显示等待连接，不影响项目记忆、偏好与 Skills 的使用。
- DSH 桥接只监听本机回环地址，动作是白名单集合；新建会话只接受 DSH 已保存的工作区与已保存的 Agent 预设模式（未传时使用 DSH 默认），不提供任意文件系统路径、删除会话或执行任意命令的接口。DSH 实时会话列表与活动流会自动排除子智能体、side、空白草稿与已归档会话；刚从新建会话弹窗创建的空白会话不会出现在列表中，但会自动打开其 Agent Leader 面板，发送第一条需求后以普通会话进入列表。Agent Leader 面板的需求输入框通过白名单 `prompt` 动作发送（空闲排队 / 运行中引导），消息会进入对应 DSH 会话历史；提问回答通过白名单 `answer_question` 动作提交，approval / plan-review 等权限审批不经过仪表盘。活动摘要从合并插件启动后的事件开始累积，不包含接入前的完整历史。
- Agent Leader 面板打开未激活（冷）会话时，DSH 会先恢复该会话的 Agent 再读取目标/任务板等实时服务；上下文占用优先使用 DSH 最近一次请求投影，无投影时使用会话表面估算，两者都不可用时显示“暂无计量”。插件清单来自当前会话 Agent 预设组合的模块列表，不等同于对整个 profile 所有插件的独立扫描；团队任务板仅在会话启用 Agent Teams 时可读；后台任务只展示该会话归属的最近记录（运行中优先）。
- 画布缩放只在 Agent Leader 面板内生效，范围固定为 60%–240%；需要把鼠标放在画布区域内并按住 Ctrl 滚动滚轮，放大（>100%）后可用鼠标拖动平移。缩放与平移是当前查看状态，不写入数据库或会话，切换会话 / 重新进入面板后回到 100% 居中。
- Leader Skill 文件位于工作区 `skills/leader/SKILL.md`，不在 DSH 自动加载的技能目录中；只有点击 Agent Leader 面板的“装载 Leader Skill”才会为当前会话启用 Team、注册到当前会话的 Agent scope 并注入 `/leader` 指令。注册随 Agent scope 生命周期存在，不写入 DSH 配置或项目记忆；DSH 重启、Agent 被释放或桥接重载后需要重新点击按钮。重复点击会先释放旧 runtime 注册再读取最新文件重新注入；其他会话不受影响。
