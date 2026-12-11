# @lynn123411/dsh-notify-user

给模型一条不结束本轮就能向用户汇报进度的通道；连续多次根工具调用没汇报时，插件会催它发一条。

## 概述

`notify_user` 是一个不结束本轮的工具。模型在干活途中调它，成功后对话流里出现一条进度汇报：结构化正文时是一张进度卡；只报摘要时按「摘要呈现」画成带圆点的卡片、去掉圆点的卡片，或一段纯文本。本轮继续，不阻塞，也不等用户回答。

连续多次根工具调用没有汇报时，插件在下一步之前注入一条提醒，让模型把当前结论和下一步发出来。汇报成功、写了散文正文、开了新回合或用户插话，计数都清零。

汇报节点站在步骤组外：两次汇报之间的工具调用各自折成一个原生子折叠，卡片本身不会被折进组里。回合进行中始终可见，回合结束后随「工作过程」一起折叠。

每个会话可以单独开关。关掉后这个会话不再催，也不再向模型提供 `notify_user`。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-notify-user
```

这条命令把包名写进 profile 的 `dependencies` 与 `dsh.profile.bundles`，包内 `cordis.patch.yml` 随之插入一条 root loader entry（`id: dsh-notify-user`）。

菜单开关在模型与推理等级菜单里，排在模型与推理等级两格之后，与官方智能体团队开关同处一个菜单：整行悬停高亮，标签旁的信息按钮解释这个开关做什么。

一个会话开不开由 `enabledFor(sessionOverrides, defaultEnabled, sessionId)` 回答：会话有自己的记录就用它，否则用默认值。判定是纯函数，宿主与浏览器两半边共用 `src/shared/config.ts` 里那一份。

会话选择保存在插件配置的 `sessionOverrides` 字典里。会话继承配置中已有的该会话值，缺省时使用 `defaultEnabled`。切回继承值会移除这次设置的覆盖。

关闭会话的主动汇报后，插件清零催办计数，并从该会话可用的工具中撤下 `notify_user`。重新打开时从零计数。

子代理会话没有汇报工具和催办，也不显示这个开关。判定同时看当前会话快照的 `subagent` 与会话列表里的 `origin`。

等待宿主配置时，菜单显示「正在加载配置…」；配置只读时，开关保留宿主值并显示「当前配置为只读」。可写时点开关会立即显示所选值，并在保存期间暂时禁用。每次保存只改当前会话。另一处先改了其他会话时，插件用新的配置修订号再尝试一次。保存失败时，开关恢复为宿主上的值并提示重试。

## 配置

配置界面在宿主「插件」页本插件的详情页上。

| 字段 | 默认 | 范围 | 说明 |
| --- | --- | --- | --- |
| `defaultEnabled` | false | 布尔 | 会话没有自己的选择时，主动汇报开不开。 |
| `sessionOverrides` | `{}` | 会话 id → 布尔 | 按会话覆盖继承值。 |
| `nudgeAfterPtc` | 15 | 0–100 | PTC 催办阈值，按 `run_code` 根调用计数。 |
| `nudgeAfterNative` | 20 | 0–100 | 非 PTC 催办阈值，按模型的直接工具调用计数。 |
| `resetOnProse` | true | 布尔 | 助手消息里写了正文就清零计数。 |
| `collapsible` | true | 布尔 | 卡片带不带折叠键；关掉后正文始终展开。 |
| `summaryOnly` | true | 布尔 | 模型只写一行标题，摘要只显示标题行。 |
| `summaryRender` | `blue` | `card` / `blue` / `prose` | 只报摘要时的呈现：圆点卡片（圆点、标题、时间），无点卡片（同样的标题行但不带圆点），或纯文本（按普通段落渲染）。 |
| `bodyExpandedByDefault` | true | 布尔 | 结构化正文模式下卡片是否默认展开。 |
| `showTime` | false | 布尔 | 标题行右侧画不画汇报时间。 |
| `cardPlacement` | `boundary` | `boundary` / `inline` | 进度卡位置：站在步骤组边界，或跟随工具行。 |

配置卡把 `summaryOnly` 画成「标题和正文 / 只报摘要」两选一，把 `collapsible` 与 `bodyExpandedByDefault` 合成「始终展开 / 默认收起 / 默认展开」三选一，把 `showTime` 画成一个开关；只报摘要时「正文显示」整行不出现，改出现「摘要呈现」（圆点卡片 / 无点卡片 / 纯文本），选「纯文本」时「显示时间」整行不出现，选「圆点卡片」或「无点卡片」时保留。

两种阈值各自接受 1–100 次。关闭某一项催办会把对应阈值设为 0，模型仍可主动汇报。重新打开时恢复该项默认值。催办阈值在按 Enter 或离开输入框时保存。保存失败会保留输入，重新进入输入框后按 Enter 或离开即可重试。

旧的 `nudgeAfter` 继续为缺少新字段的模式提供阈值，包括 0。每个模式都优先使用自己显式设置的值。读取旧配置不会触发写入，在配置页保存某个模式时只写该模式的新字段。

字段都标了 `.volatile()`，调整它们会更新现有插件实例。催办状态机在工具结果和下一步请求之间读取当前阈值。浏览器用宿主下发的同步配置引用决定进度卡的位置、汇报形态、展开方式和时间显示。配置页与会话开关通过配置表单读写。

宿主没服务这份配置时卡片整块不出现。插件同时用 `ctx.settings.configure({ auto: false })` 关掉内核按 schema 自动生成的那份设置页。

## 实现

### 装配

这一行同时承载两个半边：

- 宿主半边注册 `notify_user` 工具，并把催办状态机接到 `tools/result`（纯观察）、`session/event`（助手消息落定）与 `agent/pre-step` 三条事件上；
- 浏览器半边注册对话节点定义、进度卡渲染器（`conversation.chat.node`，key 是 `notify-user`）、跟随工具行时的渲染（`tool.call.toolview`，key 是 `notify_user`）、菜单开关（`conversation.input.model.options`，id 是 `notify-user-enabled`）与插件页配置卡（`plugins.bundle.config`，key 是包名）。

行 id 同时是配置命名空间：宿主 `Config` 与浏览器 `ctx.configForms.get('dsh-notify-user')` 读写的是同一份值。

### 节点投影

`notify_user` 的每次调用在对话流里是一个 `notify-user` 节点，位置是 `process`：它站在步骤组外，客户端的分组逻辑遇到它就结束当前组，于是两次汇报之间的工具调用各自折成一个原生子折叠。

节点座位不自带上下内边距：上下留白由宿主的 `--dsh-chat-flow-gap` 给，本插件把它提到 12px，与助手散文块同距；工具行座位保留卡片自己的内边距。

通用工具定义也会匹配同一次调用的全部事件，所以定义用 `exclusive` 认领它们，通用定义不再为这次调用建节点：

| 事件 | 认领条件 |
| --- | --- |
| `tool/call` | 工具名是 `notify_user` |
| `tool/result` | 追加写法，且 callId 在调用事件里见过 |
| `assistant/live-chunk` | 带工具名的增量与块结束事件 |
| `tool/ptc-dispatch-start` / `tool/ptc-dispatch` | 工具名是 `notify_user`。失败的结果也交给宿主通用工具定义。 |

结果事件不带工具名，按调用事件记下的 callId 认领。失败的直接调用显示失败提示和原始错误。PTC 子调用的失败结果带工具名和父调用，宿主在 `run_code` 下显示原生错误行，插件隐藏对应的进度卡。窗口里找不到调用时，宿主通用定义会补建一条没有工具名的工具行。

独占认领的事件不再交给其他 chat 定义，回合过程的工具调用计数与助手行的流式块列表因此少这一次。

位置设成 `inline` 时不注册这份定义：通用工具定义建出工具行，`tool.call.toolview` 把卡片画在行里，卡片随组折叠。失败时工具行显示失败提示和原始错误。切换位置会重挂定义，对话流当场重排。

### 只报摘要

开启后宿主半边把 `notify_user` 换成另一份定义：描述只要一行标题，参数只剩 `title`（必填），不再声明 `message`；催办注入的文案同步改成只要标题。浏览器半边只画标题行，没有正文也没有折叠键：摘要呈现选「圆点卡片」时画带圆点、标题与时间的卡片，选「无点卡片」时画同样的标题行但去掉圆点、标题靠左，选「纯文本」时按普通段落渲染。

开关只改工具面，不重挂插件：配置的 volatile 字段合并进运行中的插件后，loader 在拥有它的 fiber 上发 `loader/volatile-update`，宿主按路径里的 `summaryOnly` 换一份定义。在途调用持有旧定义，下一步用新定义。

历史卡片按新配置重画：摘要模式隐藏正文，标题仍按「模型给的标题 → 正文首行 → 兜底文案」取。关掉摘要后，旧卡片没有正文可展开，只画标题行。

### 计数口径

- 开启主动汇报的主会话立即提供 `notify_user`，催办阈值只控制提醒。
- 只数根调用。非 PTC 统计模型直接发起的工具调用（并行调用各算一次）。PTC 统计每次 `run_code`，程序内的子调用不累加。派发前取消的调用不累加，同一执行结果只统计一次。
- 两种调用分别累加。任一模式达到阈值便在下一步注入一条提醒，并清零该会话的两种计数。
- `notify_user` 成功才清零，根调用和 PTC 子调用都适用。直接调用失败仍按一次根调用计数，失败的 PTC 子调用保留已有计数。
- 助手消息里带非空白正文时清零，`resetOnProse` 关掉则不算；`reasoning` 块不算正文，失败、重试、取消的尝试也不清零。
- 新回合（`step === 1`）或用户插话清零。回合边界取宿主给的 `step`，不按消息来源枚举。
- 子代理会话不计数、不注入。
- 会话关掉主动汇报时不计数、不注入，计数一并清零。

### 设计参照

机制照 Kimi Code 的 `NotifyUser`：普通工具调用负责产出更新，独立的一层 reminder 在模型久不汇报时注入一条指令。阈值与计数口径按 DSH 的两种工具呈现方式调整。

菜单开关的形态照官方智能体团队开关（内核 `packages/client/ui-agent-team` 的 `TeamModeToggle`）：同一行结构、同一套悬停高亮与整行点击区。

进度卡的行首照宿主的 `DisclosureRow`：16px 图标框 + 6px 间距，标题文字落在行左边缘 +22px，与过程行、工具行的文字列同列；圆点居中放进那个图标框，正文竖线落在圆点圆心上（+8px）。框宽跟随宿主的字号轴（`--dsh-content-font-delta`），改字号后仍对齐。

## 模型体验

开启主动汇报的主会话从第一步起就能调用 `notify_user`。

结构化正文模式的工具描述：

> Send the user a short progress update without ending your turn. Use it when you have been working through several tool calls, when you finish a stage or change direction, or when you find something the user should know before you finish. Do not use it for the final answer: findings that belong in the reply still go in the reply.

参数两个：`title`（一行标题，60 字以内）与 `message`（结构化正文，1000 字以内）。只报摘要时描述改成只要求一行标题，参数只剩 `title`。

催办是一条 user 消息，来源 `notify-user-nudge`、`form: 'notice'`，只进模型上下文，对话流里画成一行 context。正文：

> You have gone N tool calls without a notify_user update — the user has seen no progress from you since. Send one now: a one-line title with what you have concluded so far, and a structured, chat-style message (a well structured paragraph with a few bullet points, under ~1000 characters) with the details and what you will do next, batched with your next tool calls.

只报摘要时催办只要求一行标题。

## 限制

- 子代理会话不计数、不注入。
- 窗口从调用中间开始加载时没有调用事件可认领，画成一条没有工具名的通用行。
- 没有 `meta` 的旧日志退回调用参数。
- 关掉「只报摘要」后，历史卡片没有正文可展开，只画标题行。
- 催办文案是英文，不随界面语言变。

## 验证

```sh
cd plugins/dsh-notify-user && pnpm check
```

`check` 链上每一步：

- `typecheck`：`src` 的类型闸门。
- `smoke-host.mjs` 使用 Cordis 和 `ToolRuntime` 验证配置形状、工具注册与执行、装配行以及催办接线。覆盖两种阈值默认值和分别计数、旧值回退、重复结果、派发前取消、重置规则、子代理、零阈值仍可汇报、下游拒绝以及直接和 PTC 汇报调用的失败处理。
- `smoke-client.mjs`：按 Web shell 方式装载浏览器 bundle，断言对话节点定义、位置切换会重挂定义、四处座位注册（进度卡、跟随工具行、菜单开关、配置卡）、同步展示配置、字典键集与「未声明服务读取会抛」的守卫。
- `test-nudge.mjs`：催办状态机的纯逻辑（阈值、四条清零路径、阈值与散文开关现读、按会话隔离、散文判定、开关关掉时不催且计数清零）。
- `test-config.mjs` 验证按会话开关的纯逻辑，包括默认值、会话选择优先，以及忽略无效值与原型属性。
- `test-render.mjs` 用 React 和 jsdom 验证会话开关的继承规则、不同会话并发保存、修订号冲突、失败回退、加载和只读交互、保存期间禁用和可见条件。
- `test-card.mjs` 用 React 和 jsdom 验证进度卡与配置卡，包括阈值保存失败后的草稿与重试、并发编辑、摘要与正文呈现、默认展开和宿主错误提示。
- `test-row-model.mjs`：进度卡数据视图的三条来路（`meta` / PTC 参数 / start 参数）与标题回退。
- `test-notify-node.mjs`：对话节点定义的认领范围、节点位置与卡片数据（原生调用、结果落定、流式增量与块结束、PTC 子调用、直接调用失败、PTC 失败交给原生行、结果先到、没有正文时的兜底）。
- `assert-lib-untracked.mjs`：`lib/` 是构建镜像，不入 git。

浏览器里验收：打开跑过 `notify_user` 的会话，展开回合后进度卡应站在步骤组外、前后各有一条折叠组。DOM 判据是 `[data-chat-flow-kind="notify-user"]` 的节点不在 `[data-step-process-body]` 里，`[data-step-process]` 的组头成对出现在卡片之间。

按会话开关：打开模型与推理等级菜单，模型与推理等级两格之后应有「主动汇报」一行；关掉它之后当前会话不再出现催办提示，`notify_user` 也从下一步的工具清单里消失。插件页的「默认开启」默认是关的，新会话的菜单开关应当默认是关的。
