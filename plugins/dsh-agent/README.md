# Agent 智能体（@local/dsh-agent）

一个 Host-only DSH 插件，合并原先的 **项目记忆（@local/dsh-project-memory）** 与 **实时桥接（@local/dsh-agent-bridge）** 两个插件。对 DSH 而言只安装、启用一个 bundle；对 agent仪表盘 而言 HTTP / SSE 协议保持不变。

## 合并后的能力

- **项目记忆工具**：`memory_search`、`memory_get`、`memory_load_skill`、`memory_save`、`memory_publish_skill`、`memory_stats`
- **经验的定位**：`memory_get` 读到的旧项目与已发布 Skill 只作为思路参考（分析框架、检查清单、排查顺序、验证方法与坑点）；全局 guidance、Leader Skill 与 Worker Skill 都要求结合当前目标、约束、版本、环境、数据和用户偏好具体问题具体分析，核对相似点与差异点并验证后再决定复用、调整或放弃，不照搬结论或步骤。
- **Skill 目录按需化**：`memory/skills/` 的项目记忆 Skill 标记为 `modelInvocable: false`（仍可被用户显式调用），不再出现在 DSH 默认 Skill 目录中；每轮只保留 DSH 自带的默认 Skill 目录。模型先经 `memory_search` / `memory_get` 找到相关记忆及其 `skills` / `skill_names`，仅在判断相关时调用 `memory_load_skill({ "name": "<精确名称>" })` 读取完整正文，避免无关 Skill 每轮占用 token；Leader Skill 与 Worker Skill 已同步此流程。
- **用户偏好工具**：`preference_list`、`preference_save`、`preference_delete`
- **系统提示与 Skill provider**：注册 `project-memory:guidance` 提示段；由 `memory/skills/` 提供已发布 Skill 的按需加载与用户显式调用，并在桌面端修改 Skill 文件后自动失效缓存；模型目录不包含这些项目记忆 Skill
- **实时桥接**：本机回环 HTTP + SSE，向 agent仪表盘 暴露 DSH 版本、会话列表与活动流；接收白名单动作 `prompt`、`command`、`cancel`、`create_session`、`load_leader_skill`
- **DSH 实时会话过滤**：状态快照与活动流与 DSH 侧栏默认可见列表对齐，排除 `origin: "subagent"` / `"side"` 的子智能体与 side 会话、`blank: true` 的空白草稿，以及 `workspaceRegistry.archivedSessionIds` 中被归档的会话（DSH 的“删除会话”即归档）；子智能体仍通过 `/api/leader` 的 `graph.nodes` 展示在 Leader 画布中。监听 `workspace/session-archived` / `workspace/session-unarchiving` 与 `api-session/added` / `removed` / `activity` 事件，归档或删除后立即刷新并发布快照，不等下一次轮询
- **空闲自动压缩上下文**：监听 `agent/status` 的 `idle`、`agent/created` 与 `agent/disposed`，在空闲约 700ms 后通过该 Agent 自己的 `compaction.compactNow()` 原生执行一次压缩。普通顶层会话先读取 `agent.ctx` 上的 `tokenMeter.contextPressure()`（无投影时回退 `measure()`），仅当上下文占模型窗口比例**超过 60%**时压缩；**子智能体（`origin: "subagent"` 或子智能体 header）在每轮完成既定任务并进入空闲后，不判断 60% 阈值，固定自动压缩一次上下文**。同一日志位置只尝试一次（同一轮不重复、下一轮新历史再触发），始终保留空闲保护与压缩锁；压缩期间新到的提示词由 DSH 的 `runMaintenance` 队列接管，不会被丢弃。`side` 会话仍跳过；没有 compaction 后端的预设会降级为警告而不阻断空闲。
- **Agent 提问桥接到仪表盘**：以 `{ prepend: true, global: true }` 监听 DSH `user-questions/request`，只接管普通 `ask_user_question`，保留 approval / plan-review 的原生 intent 权限流。原生 DSH Web 回答者仍通过 `next()` 收到问题；仪表盘回答与原生 UI 回答先到先得，仪表盘先答时会中止传入下游的原生 UI 分支并释放其卡片。timed 提问超时后转为 `continued`，仪表盘仍可通过 `userQuestions.answer(agent, callId, answer)` 补答。待答问题进入 `/api/state` 的 `questions` 与 `/api/leader` 的 `questions`，并通过白名单动作 `answer_question` 提交回答。
- **Agent 当前状态声明**：注册模型工具 `report_agent_status({ status, phase?, detail? })` 与 `local-agent:status-guidance` 系统提示段，要求 Agent 在开始、切换阶段、等待/阻塞和完成时用一句面向用户的话声明当前在做什么；桥接按 session 保存最新状态，写入快照的 `declaredStatus` 与 `/api/leader` 的 `leader.declaredStatus` / `graph.nodes[].declaredStatus`，供 DSH 实时卡片、Leader 头部、画布提示与状态列表展示。
- **Leader Skill 自动开启 Team**：`load_leader_skill` 在注入 `/leader` 前经 `agentTeams.setEnabled(agent, true)` 为当前会话开启智能体团队协作，使 `team_task_create/list/get/update` 可用，Leader 才能按 Skill 将任务写入仪表盘可见的团队任务板；返回 `teamEnabled` 供调用方核对。
- **每轮对话输出**：`collectLeaderPanel` 与 `GET /api/conversation?session_id=<id>` 按 `turn/start` / `turn/end` 聚合用户文本与 Agent 最终文本为最近 30 轮 `rounds`；过滤工具调用、推理、压缩标记与 `<system-reminder>`，供 DSH 实时页和 Agent Leader 页底部输出框展示。
- **会话选项与定向创建**：`GET /api/session-options` 返回工作区与全部已保存模式（含用户自定义，标出默认与损坏项）；`create_session` 接受可选 `workspace_id` 与 `agent_preset`，经 `workspaceRegistry.get()` / `agentPresets.resolve()` 校验后再调用 DSH 创建会话
- **Agent Leader 详情**：`/api/leader?session_id=<id>` 聚合子智能体树、上下文占用、Token 趋势、启用插件、轮次、目标、团队任务、后台任务与 Leader Skill 装载状态
- **动态装载 Leader Skill**：读取工作区 `skills/leader/SKILL.md`，仅注册到目标会话 Agent scope 的 runtime skill，并发送 `/leader` 指令由 DSH 原生注入；不写入 DSH 自动扫描目录或 profile
- **子智能体 Worker Skill 自动装载**：监听 `agent/created`，当创建的是子智能体（`session.header.origin === 'subagent'`）时，读取工作区 `skills/worker/SKILL.md`，把 `worker` 注册为子智能体 Agent scope 的 runtime skill，并追加 `local-agent:worker-skill` 提示段，使子智能体在第一个模型步骤就带上“先查项目记忆与 Skill、无经验再自主规划、听从 Leader 指挥”的执行规范；主会话、side/rewind 会话不会自动装载

## 数据与兼容路径

| 内容 | 默认路径 |
| --- | --- |
| 项目记忆 / 用户偏好 SQLite | `D:/My_agent/memory/project-memory.sqlite3` |
| 已发布 Skill | `D:/My_agent/memory/skills` |
| DSH 桥接发现文件 | `D:/My_agent/memory/dsh-bridge.json` |
| 工作区 Leader Skill | `D:/My_agent/skills/leader/SKILL.md` |
| 工作区 Worker Skill | `D:/My_agent/skills/worker/SKILL.md` |

沿用原数据库 schema（v2）、Skill 文件格式、桥接发现文件与 agent仪表盘 接口，无需迁移数据。原 `@local/dsh-project-memory` 与 `@local/dsh-agent-bridge` 两个 bundle 不再需要同时启用；只启用本插件即可。

## 配置

`cordis.patch.yml` 插入一行 `id: local-agent`，合并原两组配置：

```yaml
- insert:
    - id: local-agent
      name: '@local/dsh-agent'
      config:
        dbPath: 'D:/My_agent/memory/project-memory.sqlite3'
        skillsDir: 'D:/My_agent/memory/skills'
        providerName: 'project-memory'
        maxDetailChars: 20000
        defaultSearchLimit: 5
        port: 0
        discoveryFile: 'D:/My_agent/memory/dsh-bridge.json'
        leaderSkillFile: 'D:/My_agent/skills/leader/SKILL.md'
        workerSkillFile: 'D:/My_agent/skills/worker/SKILL.md'
        autoCompactEnabled: true
        autoCompactThreshold: 0.6
        autoCompactDelayMs: 700
        refreshMs: 2000
        maxEvents: 80
        bodyLimitBytes: 65536
        refreshTimeoutMs: 5000
        actionTimeoutMs: 30000
```

- 记忆配置：`dbPath`、`skillsDir`、`providerName`（默认 `project-memory`）、`maxDetailChars`（1000–100000）、`defaultSearchLimit`（1–20）。
- 桥接配置：`port`（0 为随机空闲端口）、`discoveryFile`、`leaderSkillFile`、`refreshMs`（500–60000）、`maxEvents`（10–500）、`bodyLimitBytes`（1024–1048576）、`refreshTimeoutMs`、`actionTimeoutMs`。
- Worker 配置：`workerSkillFile` 默认 `D:/My_agent/skills/worker/SKILL.md`；每次创建子智能体时读取最新文件，装载失败只记录警告、不阻断子智能体创建；插件重载时也会为当前存活的子智能体补装。
- 空闲压缩配置：`autoCompactEnabled`（默认 `true`）、`autoCompactThreshold`（默认 `0.6`，即 60%，取值 `0–1`）、`autoCompactDelayMs`（默认 `700`，范围 `100–30000`）。空闲判定使用 Agent 的 `status === 'idle'`；上下文占比优先取 `contextPressure().pressureTokens / contextWindow`，缺失时回退 `measure().totalTokens / contextWindow`。只处理普通顶层会话（含 rewind），跳过 `subagent` / `side`；每个会话的同一日志位置最多自动压缩一次，新轮次产生新日志位置后才允许再次触发。启用的预设需带有 `@deepseek-ai/dsh-compaction-basic`（当前内置 presets 与 comx `unrestricted` / `redteam` 均自带）。
- 共享发现文件 `memory/dsh-bridge.json` 写入临时令牌；agent仪表盘 后端读取，浏览器端不接触令牌。

## 代码结构

```text
plugins/dsh-agent/
  index.js                 # 合并后的 Host 插件入口：inject 五类服务，先后 apply 记忆与桥接
  lib/memory/              # 原 project-memory：tools、prompt guidance、skill provider、SQLite store
  lib/bridge/              # 原 agent-bridge：HTTP/SSE、tracker、Leader Skill loader
  lib/worker-loader.js     # 子智能体创建时自动注入 Worker Skill（Agent scope runtime skill + systemPrompt 提示段）
  lib/auto-compactor.js    # 空闲会话上下文超过 60% 时调用 Agent 自己的 compaction 服务压缩一次
  lib/question-bridge.js   # 将普通 ask_user_question 镜像到仪表盘，允许仪表盘/DSH UI 任一侧先回答
  lib/status-reporter.js   # report_agent_status 工具与状态声明系统提示段
  cordis.patch.yml         # 单一 bundle 行 local-agent
  locale/                  # 合并后的插件标题与说明
  icon.svg                 # 统一 Agent 节点图标
  test/                    # 原两套测试 + 合并接线测试
```

根入口导出 `name = 'local-agent'` 与 `inject = ['tools', 'systemPrompt', 'skills', 'agents', 'sessionController']`；`apply(ctx, config)` 在同一插件上下文内依次调用记忆与桥接的 apply，生命周期均随该插件注销。

## 开发与测试

```powershell
cd D:\My_agent\plugins\dsh-agent
node --test test/*.test.js
```

共 44 项测试：原项目记忆 12 项（工具、SQLite 检索/保存/偏好、Skill 发布质量门、迁移等）、原桥接 12 项（活动追踪、HTTP/SSE、白名单动作、Leader 聚合、Leader Skill 装载、发现文件清理、配置）、1 项合并接线测试（同时注册 10 个工具、2 个提示段、skill provider、启动桥接 HTTP 并验证 `/health`、鉴权与 `/api/state`）、2 项 Worker 自动装载测试（仅在子智能体创建/存活时注入、主会话与 side 会话跳过、重复触发不重复注册、随 Agent/插件释放清理、缺失文件与缺失服务不阻断创建），1 项快照可见性过滤测试（子智能体、side、空白、归档会话及事件不进入 DSH 实时列表，归档/恢复时快照即时跟随），6 项空闲自动压缩测试（默认 60%/700ms 配置与边界、普通会话严格超过阈值且仅空闲时压缩、子智能体每轮完成空闲后无论占比都压缩一次且同一轮不重复、side 跳过与缺失 compaction 降级、状态事件接线与在途去重、释放时取消定时器与在途压缩），5 项提问桥接测试（仪表盘回答优先并中止原生 UI 分支、原生回答优先、timed 超时后 `continued` 可补答、approval/plan-review 与非提问透传、prepend/global 监听与释放），2 项状态声明测试（归一化与边界校验、`report_agent_status` 注册并传递真实 Agent 会话），2 项对话轮次测试（轮次聚合过滤噪声与多行输出、`/api/conversation` 鉴权接口），以及 1 项桥接集成测试（questions/declaredStatus 进入快照、`answer_question` 白名单动作与参数校验）；主桥接测试同时覆盖 `/api/session-options` 与按工作区/模式创建、校验失败错误，桥接插件测试覆盖新增的归档与会话生命周期事件监听。

## 从两个旧插件切换到本插件

在 DSH 插件管理中移除 `@local/dsh-project-memory` 与 `@local/dsh-agent-bridge`，安装本目录作为唯一 bundle。不要同时启用以旧包名注册的插件：它们与新插件使用同名工具、提示段、skill provider 和持久化路径，会产生冲突。切换后重启或重新加载 profile，检查新行 `local-agent` 为 active，并确认 agent仪表盘 的“DSH 实时”和“Agent Leader”正常连接。
