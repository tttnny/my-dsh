# @lynn123411/dsh-notify-user

给模型一条不结束本轮就能向用户汇报进度的通道；连续多次根工具调用没汇报时，插件会催它发一条，用户也可以用 `/nudge` 手动催一次。

## 概述

`notify_user` 是一个不结束本轮的工具。模型在干活途中调它，成功后对话流里出现一条进度汇报：结构化正文时是一张进度卡；只报摘要时按「摘要呈现」画成带圆点的摘要卡，或一段纯文本。本轮继续，不阻塞，也不等用户回答。

连续多次根工具调用没有汇报时，插件在下一步之前注入一条提醒，让模型把当前结论和下一步发出来。汇报成功、写了散文正文或开了新回合，计数都清零；用户插话不清零。`/nudge` 命令可以让用户在当前回合中途手动催一次。

汇报节点站在步骤组外：两次汇报之间的工具调用各自折成一个原生子折叠，卡片本身不会被折进组里。回合进行中始终可见，回合结束后随「工作过程」一起折叠。

每个会话可以单独开关。关掉后这个会话不再催，也不再向模型提供 `notify_user`。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-notify-user
```

这条命令把包名写进 profile 的 `dependencies` 与 `dsh.profile.bundles`，包内 `cordis.patch.yml` 随之插入一条 root loader entry（`id: dsh-notify-user`）。

模型菜单入口在模型与推理等级菜单里，排在模型与推理等级两格之后，与官方智能体团队开关同处一个菜单，采用同类的二级菜单结构。根列表只渲染一个 `role="menuitem"` 的摘要行：左侧是「主动汇报」标签，右侧是当前状态文本（开启 / 关闭，加载中…，不可用）与右箭头，`data-model-menu-pane="notify-user"`；点击通过 `openPane({ key: 'notify-user', title: '主动汇报' })` 打开二级 pane，不在根行里放开关、信息按钮或设置按钮。二级 pane 注册在 `conversation.input.model.pane`（同 key），首行是标签与开关（Switch 覆盖整行点击区，自动聚焦），下面是说明文字；宿主提供 `pluginNavigation` 服务时 pane 里还有一个「设置…」按钮（无障碍名称「打开主动汇报设置」），点击先关闭菜单再调用 `openBundle('@lynn123411/dsh-notify-user')` 直达本插件的插件页设置，服务不存在时这个按钮不渲染。

一个会话开不开由 `enabledFor(sessionOverrides, defaultEnabled, sessionId)` 回答：会话有自己的记录就用它，否则用默认值。判定是纯函数，宿主与浏览器两半边共用 `src/shared/config.ts` 里那一份。

会话选择保存在插件配置的 `sessionOverrides` 字典里。会话继承配置中已有的该会话值，缺省时使用 `defaultEnabled`。切回继承值会移除这次设置的覆盖。

关闭会话的主动汇报后，插件清零催办计数，并从该会话可用的工具中撤下 `notify_user`。重新打开时从零计数。

子代理会话没有汇报工具和催办，也不显示菜单摘要行与二级 pane 的开关。判定统一走 `src/shared/config.ts` 的 `isSubagent`：宿主看会话头的 `origin` 与 `delegationDepth`，浏览器看会话快照的 `subagent` 与会话列表的 `origin`。宿主生成的子代理会话由 `origin: 'subagent'` 与正数 `delegationDepth` 标记，浏览器寻址到的子代理通过快照 `subagent` 标记；`side`、`rewind` 不算子代理。

等待宿主配置时，菜单摘要行右侧显示「加载中…」，pane 显示「正在加载配置…」且不画假开关；配置不可用时摘要行显示「不可用」，pane 显示「这份配置现在读不到。」。配置只读时，pane 里的开关保留宿主值、禁用并显示「当前配置为只读」。可写时点开关会立即显示所选值，并在保存期间暂时禁用。每次保存只改当前会话。另一处先改了其他会话时，插件用新的配置修订号再尝试一次。保存失败时，开关恢复为宿主上的值并提示重试。

### 手动催报

运行中的会话可以直接输入 `/nudge`。宿主命令把一条手动催报放进当前 agent 的 next-step，下一步模型会收到一条「用户要求汇报」的 notice；同时清零自动催办计数，避免下一步再自动催一次。只报摘要时手动催报同样只要求一行标题。会话关闭主动汇报、子代理会话或当前没有进行中的回合时，命令返回错误且不注入。命令在宿主的命令目录里显示为 `/nudge`，说明是英文 `Ask the model to send a progress update now`；执行成功时命令行只显示宿主本地化的完成文案，不额外返回英文结果。

## 配置

配置界面在宿主「插件」页本插件的详情页上。

| 字段 | 默认 | 范围 | 说明 |
| --- | --- | --- | --- |
| `defaultEnabled` | false | 布尔 | 会话没有自己的选择时，主动汇报开不开。 |
| `sessionOverrides` | `{}` | 会话 id → 布尔 | 按会话覆盖继承值。 |
| `nudgeAfterPtc` | 15 | 0–100 | PTC 催办阈值，按 `run_code` 根调用计数。 |
| `nudgeAfterNative` | 20 | 0–100 | 非 PTC 催办阈值，按模型的直接工具调用计数。 |
| `collapsible` | true | 布尔 | 卡片带不带折叠键；关掉后正文始终展开。 |
| `summaryOnly` | true | 布尔 | 模型只写一行标题，摘要只显示标题行。 |
| `summaryRender` | `card` | `card` / `prose` | 只报摘要时的呈现：带圆点的摘要卡（圆点、标题、时间），或纯文本（按普通段落渲染）。 |
| `bodyExpandedByDefault` | true | 布尔 | 结构化正文模式下卡片是否默认展开。 |
| `showTime` | false | 布尔 | 标题行右侧画不画汇报时间。 |

配置卡把 `summaryOnly` 画成「标题和正文 / 只报摘要」两选一，把 `collapsible` 与 `bodyExpandedByDefault` 合成「始终展开 / 默认收起 / 默认展开」三选一，把 `showTime` 画成一个开关；只报摘要时「正文显示」整行不出现，改出现「摘要呈现」（圆点卡片 / 纯文本），选「纯文本」时「显示时间」整行不出现，选「圆点卡片」时保留。

「汇报显示」区底部有一块只读的示例预览：用同一份示例标题、正文与固定的示例时间，按当前的汇报形态、摘要呈现、正文显示与显示时间即时渲染真实进度卡，不发送任何内容；点预览里的展开键只在本地展开/收起。预览上方有 `aria-live="polite"` 的隐藏文字说明当前选择。

两种阈值各自接受 1–100 次。关闭某一项催办会把对应阈值设为 0，模型仍可主动汇报。重新打开时恢复该项默认值（15 / 20）。阈值旁有「恢复默认（15 / 20）」按钮，点击写回对应默认值；已是默认值时按钮禁用。催办阈值在按 Enter 或离开输入框时保存。保存失败会保留输入，并让警告通过 `aria-describedby` 关联回输入框；输入非法时输入框带 `aria-invalid="true"`，错误区域用 `role="alert"`。重新进入输入框后按 Enter 或离开即可重试。

### 旧配置迁移

- 旧的 `nudgeAfter` 兼容字段与回退解析已删除：只保存了旧键、两个新阈值字段都为空的配置不再回退旧值，按新的默认阈值 15 / 20 处理；不再出现在 schema 与配置卡中。
- `cardPlacement` 已删除：保存过 `inline` 的配置按步骤组边界渲染，卡片不再跟随工具行或随工具组折叠；旧文件里残留的键不会生效。
- `resetOnProse` 已删除：旧配置里残留的这个键不会生效，助手消息里带非空白正文时始终清零计数；不再出现在 schema 与配置卡中。旧 profile 仍能加载，其余字段不受影响。
- 旧的 `summaryRender: 'blue'`（无点卡片）与 `'card'` 合并为「带圆点的摘要卡」`card`：schema 用纯 union 接受 `card` / `blue` / `prose` 以保留旧 profile 值（序列化重水合后仍可校验），宿主读取函数 `summaryRenderOf`、客户端 `readConfig` 与 `NotifyCard` 读取处把旧 `blue` 归一化为 `card`；默认值也是 `card`，新写入只会有 `card` 或 `prose`。

字段都标了 `.volatile()`，调整它们会更新现有插件实例。催办状态机在工具结果和下一步请求之间读取当前阈值。浏览器用宿主下发的同步配置引用决定进度卡的汇报形态、展开方式和时间显示。配置页与会话开关通过配置表单读写。

宿主没服务这份配置时卡片整块不出现。插件同时用 `ctx.settings.configure({ auto: false })` 关掉内核按 schema 自动生成的那份设置页。

## 实现

### 装配

这一行同时承载两个半边：

- 宿主半边注册 `notify_user` 工具，并把催办状态机接到 `tools/result`（纯观察）、`session/event`（助手消息落定）与 `agent/pre-step` 三条事件上；`commands` 服务存在时再注册 `/nudge` 命令（可选注入，不在顶层 `inject` 里）；
- 浏览器半边注册进度卡与催报行两个对话节点定义、进度卡渲染器（`conversation.chat.node`，key 是 `notify-user`）、催报行渲染器（同座位，key 是 `notify-user-nudge`）、模型菜单摘要行（`conversation.input.model.options`，id 是 `notify-user-enabled`）、同名二级 pane（`conversation.input.model.pane`，key 是 `notify-user`，注入配置表单与基于 `ctx.get('pluginNavigation')` 的 `openBundle` 设置入口）与插件页配置卡（`plugins.bundle.config`，key 是包名）。

行 id 同时是配置命名空间：宿主 `Config` 与浏览器 `ctx.configForms.get('dsh-notify-user')` 读写的是同一份值。

浏览器半边只在插件生命周期内注册一次两个对话节点定义；配置或同步的展示字段变化不会重挂定义，因此已认领但尚未落定的调用状态不会因改配置丢失。`pluginNavigation` 通过可选的 `ctx.get` 读取，没有写进顶层 `inject`；服务缺失时 pane 不渲染「设置…」按钮。

### 节点投影

`notify_user` 的每次调用在对话流里是一个 `notify-user` 节点：正常汇报卡的 `groupTree` 是 `process`，站在步骤组外，客户端的分组逻辑遇到它就结束当前组，于是两次汇报之间的工具调用各自折成一个原生子折叠；失败汇报卡不设 `groupTree`。只有步骤组边界这一条渲染路径，原 `cardPlacement: inline` 的 `NotifyRow` 与 `tool.call.toolview` 注册已删除。

催报本身是一个 `notify-user-nudge` 节点：定义对 `user/message` 里来源为 `notify-user-nudge` 的追加事件独占认领，投影成一行 context。行首用宿主的上下文注入图标与折叠行，标题和摘要按界面语言本地化（中文显示「汇报提醒 · 已 N 次工具调用未汇报」）；展开后是发给模型的英文催报正文。旧日志没有 `count` 时从英文摘要里解析次数，解析不到时显示通用摘要。

节点座位不自带上下内边距：上下留白由宿主的 `--dsh-chat-flow-gap` 给，本插件把它提到 12px，与助手散文块同距。

直接工具调用的事件会被通用工具定义与插件定义同时匹配，所以定义对直接调用事件用 `exclusive` 认领，通用定义不再为这次直接调用另建工具节点；PTC 子调用事件不独占认领，留给宿主聚合进 `run_code` 的子调用树，插件同时生成独立进度卡：

| 事件 | 认领条件 |
| --- | --- |
| `tool/call` | 工具名是 `notify_user`（`exclusive: true`，`start`） |
| `tool/result` | 追加写法，且满足其一：callId 在窗口已见的调用/完成集合中，或结果 `meta` 带 `dshNotifyUser: true`（`exclusive: true`，`update`；仅凭 `meta` 认领可覆盖窗口从调用中间开始加载的情形） |
| `assistant/live-chunk` | 带工具名的 `block-end`（工具块）与 `tool-call-delta` 事件（`exclusive: true`，`start`） |
| `tool/ptc-dispatch-start` / `tool/ptc-dispatch` | 工具名是 `notify_user`（不独占，`start` / `update`；失败的 `tool/ptc-dispatch` 也不独占） |
| `user/message` | 来源 `kind` 是 `notify-user-nudge` 的追加事件（`exclusive: true`，`start`；渲染成催报行而不是宿主通用 context 行） |

结果事件不带工具名，直接调用结果按调用事件记下的 callId 或结果 `meta.dshNotifyUser` 认领。失败的直接调用显示失败提示和原始错误。PTC 子调用事件继续由宿主聚合为 `run_code` 的子调用（成功和失败都在原生 `subCalls` 中）：成功的 PTC 子调用额外显示一张进度卡，失败 PTC 子调用的进度卡设为隐藏（`visibility: 'hidden'`、`useNativeError: true`），由宿主在 `run_code` 下显示原生错误行。窗口里找不到调用、又没有 `dshNotifyUser` 标记的旧结果事件不被认领，仍由宿主通用定义处理。

`exclusive` 认领的直接调用事件不再交给其他 chat 定义，宿主通用工具节点、回合过程的工具调用计数与助手行的流式块列表因此都不重复包含这次直接汇报；PTC 子调用事件不独占，宿主原生 `run_code` 子调用聚合保持完整，插件按 `subCallId` 各建一个 `notify-user` 节点，顶层渲染项中进度卡不重复。

### 只报摘要

开启后宿主半边把 `notify_user` 换成另一份定义：描述只要一行标题，参数只剩 `title`（必填），不再声明 `message`；催办注入的文案同步改成只要标题。摘要呈现只有「圆点卡片」与「纯文本」两档：圆点卡片画带圆点、标题与时间的卡片，纯文本按普通段落渲染。旧的 `blue` 与 `card` 合并为 `card`（带圆点）。

开关只改工具面，不重挂插件：配置的 volatile 字段合并进运行中的插件后，loader 在拥有它的 fiber 上发 `loader/volatile-update`，宿主按路径里的 `summaryOnly` 换一份工具定义。在途调用持有旧定义，下一步用新定义。

节点数据记录本次汇报自身的 `format`（`summary` / `structured`，写入工具结果 `meta` 可回放）：摘要格式隐藏正文，结构化格式有正文时按「正文显示」展开或收起，之后切换「只报摘要」只影响新汇报与设置页预览，不重画历史卡格式。旧数据没有 `format` 时按 `structured` 处理，保留原有正文可见。标题仍按「模型给的标题 → 正文首行 → 兜底文案」取；标题先裁剪首尾空白，空白标题按未提供处理。

### 计数口径

- 开启主动汇报的主会话立即提供 `notify_user`，催办阈值只控制提醒。
- 只数根调用。非 PTC 统计模型直接发起的工具调用（并行调用各算一次）。PTC 统计每次 `run_code`，程序内的子调用不累加。派发前取消的调用不累加，同一执行结果只统计一次。
- 两种调用分别累加。任一模式达到阈值便在下一步注入一条提醒，并清零该会话的两种计数。
- `notify_user` 成功才清零，根调用和 PTC 子调用都适用。直接调用失败仍按一次根调用计数，失败的 PTC 子调用保留已有计数。
- 助手消息里带非空白正文时清零；`reasoning` 块不算正文，失败、重试、取消的尝试也不清零。
- 新回合（`step === 1`）清零。回合中途的用户消息是插话（宿主的 steer，只在下一步送达），不重置计数；回合边界取宿主给的 `step`，不按消息来源枚举。
- 子代理会话不计数、不注入；宿主按共享的 `isSubagent` 看 `origin` 与 `delegationDepth`，浏览器按同一函数看快照 `subagent` 与会话列表 `origin`。
- 会话关掉主动汇报时不计数、不注入，计数一并清零。
- `/nudge` 手动催报不增加计数，注入后清零自动计数；它只在当前回合运行中且会话已开启时生效。

### 无障碍与状态

未落定（`settled: false`）的进度卡与纯文本汇报带 `aria-busy="true"`，并在视觉隐藏的 `role="status"` 文案里分别读作「正在汇报…」与落定后的「汇报已发送」；视觉上的 `TextShimmer` 之外补充可读语义。阈值校验失败时输入框带 `aria-invalid`，错误信息用 `role="alert"` 并通过 `aria-describedby` 关联；保存失败的提示也会关联回对应输入框。

### 设计参照

机制照 Kimi Code 的 `NotifyUser`：普通工具调用负责产出更新，独立的一层 reminder 在模型久不汇报时注入一条指令。阈值与计数口径按 DSH 的两种工具呈现方式调整。

模型菜单的形态照官方智能体团队开关（内核 `packages/client/ui-agent-team` 的 `TeamModeToggle` 与其 module.css）：根行是 34px 最小高度的 `role="menuitem"` 摘要（左右内边距 8px，标签 `flex: 1` 省略号，状态与 12px 箭头用 tertiary 色，悬停/聚焦高亮）；二级 pane 内首行是 label 与 Switch，Switch 的相对定位 `::after` 覆盖整行作为点击区；说明文字与设置按钮在下方。旧的内联信息 Tooltip 与根行设置按钮已删除；设置入口沿用宿主 `pluginNavigation.openBundle`，点击前先 `dismiss()`。

进度卡的行首照宿主的 `DisclosureRow`：16px 图标框 + 6px 间距，标题文字落在行左边缘 +22px，与过程行、工具行的文字列同列；圆点居中放进那个图标框，正文竖线落在圆点圆心上（+8px）。框宽跟随宿主的字号轴（`--dsh-content-font-delta`），改字号后仍对齐。

## 模型体验

开启主动汇报的主会话从第一步起就能调用 `notify_user`。

结构化正文模式的工具描述：

> Send the user a short progress update without ending your turn. Use it when you have been working through several tool calls, when you finish a stage or change direction, or when you find something the user should know before you finish. Do not use it for the final answer: findings that belong in the reply still go in the reply.

参数两个：`title`（一行标题，60 字以内）与 `message`（结构化正文，1000 字以内）。只报摘要时描述改成只要求一行标题，参数只剩 `title`。`title` 首尾空白会先被裁剪，空白标题按未提供处理。

催办是一条 user 消息，来源 `notify-user-nudge`、`form: 'notice'`，只进模型上下文，对话流里画成一行 context。自动催办带 `count`，手动催办带 `manual: true`。正文：

> You have gone N tool calls without a notify_user update. Call notify_user now with a short progress update; you can batch it with your next tool calls.

只报摘要时催办只要求一行标题（`Call notify_user now with a one-line title; you can batch it with your next tool calls.`）。手动催办把前半句换成 `The user asked for a progress update.`，不再重复格式说明。对话流里可见的摘要按界面语言本地化，展开后的模型提示保持英文。

## 限制

- 子代理会话不计数、不注入；判定前提是宿主生成的子代理会话在会话头标有 `origin: 'subagent'` 或正数 `delegationDepth`，浏览器能读到快照 `subagent` 或列表 `origin`。
- 窗口从调用中间开始加载、只有 `tool/result` 时，带 `meta.dshNotifyUser: true` 的新日志直接认领渲染进度卡（含失败分支）；无标记的旧日志不猜测形状，仍画通用行。
- 没有 `meta` 的旧日志退回调用参数。
- 切换「只报摘要」不改写已生成卡片的 `format`：摘要卡保持只有标题，结构化卡保留正文展开能力。
- 旧 `nudgeAfter` 的自定义阈值不再生效，统一回到 15 / 20；需要在两个新字段里重新设置。旧 `cardPlacement: inline` 回到步骤组边界布局；旧 `summaryRender: 'blue'` 按圆点卡片呈现。
- 只报摘要的纯文本模式不显示时间；摘要把无点卡片合并到圆点卡片后没有无点档。
- 催报行折叠时显示的标题与摘要按界面语言本地化；展开后的模型提示仍是英文。`/nudge` 的命令描述与错误文案由宿主命令目录显示，仍是英文。
- 模型菜单的设置入口依赖宿主提供 `pluginNavigation` 服务；宿主未提供时不渲染。

## 验证

```sh
cd plugins/dsh-notify-user && pnpm check
```

`check` 链上每一步：

- `typecheck`：`src` 的类型闸门。
- `smoke-host.mjs` 使用 Cordis 和 `ToolRuntime` 验证配置形状（含旧 `nudgeAfter` 不再进 schema、`resetOnProse` 不再进 schema 但旧配置仍可加载、旧 `summaryRender: 'blue'` 被纯 union 保留并在 `summaryRenderOf` 读取时归一化为 `card`），并用 `Config.toJSON()` → `new Schema(serialized)` 重水合后校验当前形状配置、`blue` 配置与旧 `resetOnProse` 配置、拒绝未知值（回归 schema transform 回调丢失导致的客户端一直加载问题）。同时覆盖工具注册与执行、装配行、催办接线、两种阈值默认值和分别计数、旧 `nudgeAfter` 不回退、重复结果、派发前取消、重置规则、子代理（含仅 `delegationDepth` 的子代理与 `side` 普通会话）、零阈值仍可汇报、下游拒绝、直接和 PTC 汇报调用的失败处理，以及 `/nudge` 的注册、手动注入、计数清零、只报摘要文案与关闭/子代理/空闲错误分支。
- `smoke-client.mjs`：按 Web shell 方式装载浏览器 bundle，断言进度卡与催报行两个对话节点定义只注册一次、配置变化不重挂定义、不再注册 `tool.call.toolview`、五处座位注册（进度卡、催报行、模型菜单摘要行、模型菜单二级 pane、配置卡）、同步展示配置、菜单设置入口经注入读取 `pluginNavigation` 且未写进顶层 `inject`（缺服务时不渲染，出现后 `openBundle` 收到包名）、pane key 与字典键集、以及「未声明服务读取会抛」的守卫。
- `test-nudge.mjs`：催办状态机的纯逻辑（阈值、清零路径、阈值现读、按会话隔离、散文判定、开关关掉时不催且计数清零、精简后的催办文案、手动催办消息与 `manual` 标记）。
- `test-config.mjs` 验证按会话开关的纯逻辑，包括默认值、会话选择优先、忽略无效值与原型属性、阈值归一化、旧 `summaryRender` 映射与共享子代理判定。
- `test-render.mjs` 用 React 和 jsdom 验证模型菜单二级结构：根 summary 是唯一 `role="menuitem"`，右侧状态随开启/关闭/加载/不可用变化，点击只调用 `openPane({ key, title })`，不再有内联开关/说明/设置/旧 info 入口；pane 首行 label + autoFocus Switch、说明文字、加载/只读/不可用提示，以及设置按钮位置与点击顺序（先 `dismiss` 再 `openBundle`，不改开关；无服务时不渲染）。同时验证催报行中文摘要、手动/旧日志兜底、展开显示模型上下文与英文界面；保留会话开关的继承规则、不同会话并发保存、修订号冲突、失败回退、保存期间禁用与 `side` 会话不隐藏等测试。
- `test-card.mjs` 用 React 和 jsdom 验证进度卡与配置卡，包括阈值保存失败后的草稿与重试、并发编辑、阈值恢复默认（15 / 20）与失败关联、`aria-invalid` / `aria-describedby` / `role="alert"`、空白标题回退、`aria-busy` 与可读状态、摘要与正文呈现（旧 `blue` 映射、无点档消失）、默认展开和宿主错误提示；还验证「汇报显示」只读实时预览随四项设置即时变化且不写入/不发送，以及修改默认值时保留会话单独设置。
- `test-row-model.mjs`：标题裁剪与空白标题回退、标题取正文首行、码点截断与时间格式。
- `test-notify-node.mjs`：对话节点定义的认领范围、节点位置与卡片数据（原生调用、结果落定、流式增量与块结束、PTC 子调用、直接调用失败、PTC 失败交给原生行、结果先到、没有正文时的兜底），以及催报行定义的独占认领、次数/手动标记与旧日志摘要解析。
- `test-host-assembler.mjs`：装载本机 devDependencies 当前版本的宿主 `ui-conversation` assembler 与 `ui-chat` 的定义、视图和分组规则，把本插件注册的节点定义与真实会话事件喂给宿主；断言 `notify-user` 被投影、直接调用独占认领没有让宿主工具定义多建节点、正常卡片作为顶层渲染项位于两个 process 组之间且不在任何 process 组成员列表里（因此渲染时不会进入 `[data-step-process-body]`），并覆盖 PTC 子调用保留在宿主 `run_code` 的 `subCalls` 中（成功卡可见、失败卡隐藏且顶层进度卡不重复）以及窗口只有 `tool/result` 时凭 `meta.dshNotifyUser` 出卡、无标记旧结果不补建宿主工具行；同时把一条 `notify-user-nudge` 的 `user/message` 喂给宿主，断言它独占投影为 `notify-user-nudge` 行而不是宿主通用 context 行。
- `assert-lib-untracked.mjs`：`lib/` 是构建镜像，不入 git。

浏览器里验收：打开跑过 `notify_user` 的会话，展开回合后进度卡应站在步骤组外、前后各有一条折叠组。DOM 判据是 `[data-chat-flow-kind="notify-user"]` 的节点不在 `[data-step-process-body]` 里，`[data-step-process]` 的组头成对出现在卡片之间。

按会话开关：打开模型与推理等级菜单，模型与推理等级两格之后应有「主动汇报」摘要行，右侧显示开启/关闭与右箭头；点击进入二级 pane，首行开关自动获得焦点，整行可点，说明文字在下方；有 `pluginNavigation` 时 pane 里有「设置…」按钮，点击先关闭菜单再打开插件页配置卡；关掉开关后当前会话不再出现催办提示，`notify_user` 也从下一步的工具清单里消失。插件页的「新会话默认开启」默认是关的，新会话的菜单开关应当默认是关的；配置页应立刻显示配置（不再停在「正在加载配置…」）。配置页里切换汇报形态/摘要呈现/正文显示/显示时间应立即更新「预览」，阈值旁的「恢复默认」写回 15 / 20。
