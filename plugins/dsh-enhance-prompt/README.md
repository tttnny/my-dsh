# @lynn123411/dsh-enhance-prompt — 输入区增强

输入框里的两件事：助手消息结束后建议下一句；有草稿时，点模型选择器左侧的六芒星按钮把当前草稿改写成更完整的提示词。界面显示名是「输入区增强」，npm 包名与 Loader id 保持兼容。

## 概述

这个插件把原来的 `dsh-composer-predictions` 和 `dsh-enhance-prompt` 合成一个包，覆盖输入框里的两条增强路径：

- **输入预测**（仅主会话）：主会话的助手消息一结束就在空输入框里给出下一句建议，默认只预测 1 条候选。Tab 采纳当前候选；有多个候选时 Alt+↓ / Alt+↑ 换候选。只补全草稿，不发送消息。
- **增强提示词**：有草稿时，点输入框右下角、模型选择器左侧的六芒星按钮。增强期间结果在输入框旁流式预览，可随时停止；完成后可复制或替换草稿。原稿在替换前保持不动。草稿为空时按钮不显示。结果弹窗默认出现在页面顶部。

输入预测和增强提示词都只改草稿，不写会话历史，也不碰附件。模型辅助调用走宿主 `ctx.llm`，浏览器只向同源宿主路由读取状态，没有第二份凭据。输入预测由宿主在助手消息结束时触发并持久化，浏览器刷新、关闭页面或无界面运行都不会打断宿主侧的预测。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-enhance-prompt
```

这条命令把包写进 profile 的 `dependencies` 与 `dsh.profile.bundles`。包内 `cordis.patch.yml` 插入一条根层 Loader 行（`id: enhance-prompt`），同一条行同时装载宿主半边和浏览器半边。

输入预测默认开启，增强提示词由输入框按钮触发。

在**插件 → 输入区增强**下分别配置「输入预测」和「增强提示词」。

## 配置

配置卡按「输入预测」和「增强提示词」分组：输入预测组首行是「启用输入预测」开关，往下依次是预测模型、候选数量和思考强度；增强提示词组设置模型和思考强度。两项模型默认跟随当前会话。指定其他模型或思考强度可能无法复用前缀缓存，单次调用成本可能升高。

开关、模型、候选数量和思考强度的修改都先写入页面草稿（底部出现「有未保存的修改」），点底部「保存」才提交生效，不会拨动开关就即时保存；「恢复默认值」把草稿恢复为开关开启、模型与思考强度跟随会话、候选数 1。下表列出宿主支持的配置，页面保存和恢复默认值只涉及 `predict.enabled`、两组的 `provider`/`model`/`reasoningEffort` 以及 `predict.maxSuggestions`，其余参数由宿主配置管理。

| 字段 | 默认 | 范围 | 说明 |
| --- | --- | --- | --- |
| `predict.enabled` | true | 布尔 | 输入预测开关。关掉后不再请求，也不再显示下一句建议。 |
| `predict.provider` / `predict.model` | `""` / `""` | 字符串 | 预测模型。两个都空表示跟随当前会话；只填一个不会被接受。 |
| `predict.maxOutputTokens` | 220 | 16–4096 | 切换到其他模型时的输出上限。同模型复用前缀时沿用主请求的 `maxTokens`。 |
| `predict.timeoutMs` | 60000 | 1000–120000 | 单次预测调用超时，含模型准备。ACP 等待同会话的时间线或增强请求另计，最多 25 秒。 |
| `predict.maxSuggestions` | 1 | 1–5 | 一次返回的候选数。 |
| `predict.reasoningEffort` | `""` | 空 / `off` / `minimal` / `low` / `medium` / `high` / `xhigh` / `max` | 空表示跟随主会话的思考强度；指定值会覆盖。 |
| `enhance.provider` / `enhance.model` | `""` / `""` | 字符串 | 增强模型。两个都空表示跟随当前会话。 |
| `enhance.timeoutMs` | 20000 | 500–120000 | 单次增强超时。 |
| `enhance.maxOutputTokens` | 1000 | 64–4096 | 独立增强或切换到其他模型时的输出上限。同模型复用前缀时沿用主请求限制。 |
| `enhance.minTextLength` | 1 | 1–10000 | 送模型前的最短字符数。按钮本身只按「全空」置灰。 |
| `enhance.reasoningEffort` | `""` | 空 / `off` / `minimal` / `low` / `medium` / `high` / `xhigh` / `max` | 空表示跟随当前会话的思考强度。`xhigh` 对应宿主模型目录可声明的档位。 |

配置保存在 patch 行 `id: enhance-prompt` 的 `config` 里。除了配置卡，也可以直接改插件自己的 `cordis.patch.yml`，或在 profile 的 `cordis.patch.yml` 里用同一个 id 覆盖 `config`，然后重组 profile。

保存失败时保留草稿。旧配置中的 `predict.nextEnabled: false` 只在没有显式设置 `predict.enabled` 时迁移为 `predict.enabled: false`；显式的新键优先。

## 实现

### 装配

一条根层 Loader 行同时装载两个半边：

- 宿主半边注册四条同源路由：`POST /enhance-prompt/v1`（增强，SSE）、`POST /enhance-prompt/prediction`（读取持久化预测状态，或在 body 带 `action: 'retry'` 时响应手动重试）、`GET/POST /enhance-prompt/settings`、`GET /enhance-prompt/models`。旧的 `/enhance-prompt/predict` 与 `/enhance-prompt/predict/v2` 路由及其 SSE 辅助函数已删除。
- 浏览器半边注册一个 `conversation.input.overlay`（下一句建议的幽灵 `enhance-prompt-prediction`，`order: 10`）、`conversation.input.right`（增强按钮，`order: -10`，在模型选择器之前）和 `plugins.bundle.config`（key 是包名，配置卡）。`dsh.client.inject` 声明 `@deepseek-ai/dsh-client-ui-conversation`、`@deepseek-ai/dsh-client-locale`、`@deepseek-ai/dsh-client-ui-plugin-manager`、`@deepseek-ai/dsh-client-ui-primitives`，用宿主的 `HoverCard` 包住增强按钮显示标签、忙碌/禁用原因与配置入口提示；按钮仍保留 `aria-label` 与原生 `title` 兜底，原语不可用时退回普通按钮。

宿主路由都要求 owner：`ctx.connection.admit(request)` 拒绝匿名与非 owner，被拒时不会走到模型调用。预测与增强共用同一份 `state.options`，配置保存时同步替换，后续请求立即用新值。

没有 `webServer` 的组合（例如 `headless` profile）会跳过全部 HTTP 路由，只保留宿主侧的回合事件监听、预测调用和持久化；因此无头模式不需要浏览器，也不会因为缺少路由服务而启动失败。

### 双跟随的前缀约定

增强和预测分别标记为 `prompt-enhance` 和 `prompt-predict`。使用本地 Antigravity ACP 时，已有对话的辅助任务及官方 `timeline-report` 基础报告通过 `session/fork` 复用母会话，只追加辅助指令。生成期间同一会话的请求排队，工具只展示签名，无法执行。若源会话已释放、路由变化或历史不匹配，停止该请求，避免全量重放。无历史的首次增强、仅含子报告的汇总和独立格式修复没有可复用的聊天前缀。实际缓存读数以 `agy` 上报为准。

预测和增强的模型、思考强度都选「跟随会话」时，各自以最近一次主请求的 `request/header` 为准。尚未发出主请求的选择器变更没有对应缓存。

- 两条路径都沿用完整的 `header.config`，包括模型、思考强度、温度、输出上限和 `stop`。不执行档位回退。若 `prepareCall` 解析出的配置不一致，停止调用。
- 消息来自当前 `deriveMessages()`，会话 ID、工具声明和 `toolHistory()` 沿用主会话。辅助指令只加在尾部。压缩或消息投影改变了历史时，以内核当前派生结果为准。
- 这些约束保证插件发给 DSH 的请求形状。实际命中取决于适配器序列化、网关路由、缓存保留时间和服务端分块。旧会话首次调用可能按全量输入计费。
- 用 Magpie 核验时，对齐 `session`、`model`、`effort`、时间和端点。对输入与缓存分列的记录，缓存读取占比为 `cache_read_tokens / (input_tokens + cache_read_tokens + cache_write_tokens)`。重复增强还可能复用增强模板，不能据此单独证明主请求前缀相同。

### 输入预测

宿主复用主会话的完整请求前缀，并在 history 末尾追加一条 user 预测指令：

- `next`：只在最近一条消息是助手回复时工作；预测用户接下来最可能发送的单条下一条消息。指令要求从最新消息开始聚焦，最新消息不足以推断时再逐步向前扩展上下文；多条候选是这同一条消息的不同备选，指令明确禁止把助手回复、模拟对话或后续多轮消息写进同一条候选。
- 前缀由 `session.deriveMessages()`、`session.requestHeader()?.tools` 与 `session.toolHistory()` 组成；不改写 system 消息，也不把预测指令放进 `system` 参数。
- 宿主在助手消息落定时记下会话序号。等待或准备调用期间若序号发生变化，本轮跳过预测；同一轮紧随助手消息的 `step/end`、`turn/end` 与时间线报告不改变对话内容，可继续预测。只有显式配置 `predict.provider` / `predict.model` 时才切换到自定义路由。
- 预测中输入框显示「正在预测中……」；有预测结果时，输入框为空就整句以灰色显示，输入与候选开头一致时只把未输入的后缀以灰色接在后面；草稿含换行（`Shift+Enter` 产生的 `<br>` 或独立段落）时同样按换行拼接后比对前缀。草稿非空时要求光标确认在草稿末尾；光标还没落进输入框时按未聚焦处理，所以点进输入框不会让提示闪一下。
- 宿主监听 `session/event`：带正文且没有工具调用的 `assistant/message` 一落定，即在该回合的持久化 KV 存储里先写一条 `pending` 记录，再调用模型；`turn/end` 仍按完成 / 最大 token 的规则兜底（已有记录会挡住重复调用）。结果按 `sessionId + turn` 落盘为 `ready`、`none` 或 `error`。
- 预测过程中关闭浏览器或整个 Web 界面都不影响宿主任务；重新打开页面时会从 `/enhance-prompt/prediction` 读回持久化结果。无头运行同样走宿主事件触发，并在 `agent/turn-stopping` 等待预测落盘，不需要浏览器参与；若事件 `payload.signal` 提供，会把该取消信号接入预测任务（取消内部任务 controller，与 `predict.timeoutMs` 超时 signal 一并传给 `prepareCall`/流请求），在 `finally` 移除监听器，监听器本身返回 `undefined`，不改变 serial 返回值契约。
- 预测调用超时或模型故障会持久化为 `error`，输入框显示「预测请求错误」，错误文字旁有一个 22px 高的小「重试」按钮（复用 locale `retry` 文案）。仅当错误原因为 `model-unavailable` 时，「重试」前还会多一个同规格的「配置模型」按钮：点击通过官方 `pluginNavigation.openBundle('@lynn123411/dsh-enhance-prompt')` 打开插件详情的「设置」tab，不切换当前会话；宿主未提供 `pluginNavigation` 时不渲染该按钮，其他错误仍只有「重试」。错误文字与按钮渲染在独立图层上，外层 `pointer-events: none`、按钮 `pointer-events: auto`，不再塞在 `aria-hidden`、`pointer-events: none` 的排版副本里；草稿非空或编辑器聚焦时按原规则收起，不遮挡输入。点击「重试」后客户端先本地切到 `pending`（显示「正在预测中……」），同时向 `/enhance-prompt/prediction` POST `{ sessionId, action: 'retry', turn }`，响应后再驱动一次状态轮询。同一 ACP 会话已有时间线或增强请求时，先等待它们结束，再启动预测计时。等候超过 25 秒、进入新一轮或宿主重启中断时，过期预测以 `none` 结束，不自动重发。
- 模型输出按 `<candidate>` 标签逐条清理：去掉首尾空白，跳过 `NONE`、重复项、提示词自身的标签和任务句；候选正文原样保留（包括引号和编号）。
- 持久化存储按 session 维护最新记录索引，`/prediction` 直接读索引，只返回回合号等于当前回合的记录；回合号大于当前回合的记录不会展示，没有对应记录时返回 `waiting` 或 `idle` 状态。每个 session 只保留最近 20 回合（`PREDICTION_RETENTION_TURNS`），更老的记录在新结果落盘或启动恢复时从内存和 KV 删除，旧的记录键与记录内容格式仍可读取并在原地更新。

浏览器半边把宿主持久化的快照当作唯一事实来源（除用户手动点击「重试」触发宿主重跑外不改动宿主状态）：显示什么完全由「快照 + 草稿 + 光标是否在末尾」推导出来。光标有三种状态：在末尾、不在末尾、未知（选区还没落进输入框）；只有「不在末尾」和「未知」会让非空草稿收起建议。Tab 采纳只把后缀写进草稿，不改任何状态，所以采纳后删掉一个字符或清空草稿，同一条建议会立刻回来。Alt+↓ / Alt+↑ 只改当前候选序号，换回合时归零。

灰色文字不靠量光标来定位：插件在输入框上叠一层与它同盒、同排版的副本，副本里先放一遍不可见的草稿，再接灰色后缀、候选序号和快捷键键帽：多个候选时显示 `Tab / Alt+↓ / Alt+↑`，只有一个候选时只显示 `Tab`，由浏览器自己排版。键帽字号用 em 相对正文缩放并和文字垂直对齐；`Tab`、`Alt+↓`、`Alt+↑` 各自有独立边框，以 `/` 分隔。副本比输入框高时，插件临时把输入框的最小高度撑到副本内容高度，避免折行后的建议被裁掉，内容变短时随之收缩，视图隐藏时恢复；不会把输入框压到宿主原生最小高度以下，所以打字或预测收起时输入框不会向上跳动。滚动时只更新副本位置，不会把滚动条重置回顶部。编辑器文本在输入法组合结束等时机异步落定后，插件通过 MutationObserver 重新计算镜像文本，前缀一致时灰色后缀会立即恢复显示。结果是灰色文字与草稿落在同一条基线上，够长时像真实文字一样折行，输入框滚动时跟着走并裁在可见区域内。编辑器把换行画成 `<br>` 或独立段落时，副本把它们折算成 `\n` 后与草稿比对，只要各段落排版一致就照常显示后缀。副本只复制决定字形位置的排版属性，不改宿主的编辑器节点；输入框里出现 `@` 引用等带盒子的内容时不显示副本。

它只读取宿主持久化状态；`pending` / `waiting` 状态按 500ms、1s、2s、4s、8s 的退避间隔重新读取（此后封顶 8s），累计约 150 秒或达到 300 次轮询上限后把快照置为 `error`（输入框以灰色显示「预测请求错误」），不再静默停在「正在预测中……」。页面隐藏时暂停轮询并取消在途请求，回到可见时立即重新拉取一次并重新计数。页面刷新会恢复同一回合已有的建议，绝不会因此再次触发预测；唯一由浏览器主动触发重新预测的路径是用户在错误态点击「重试」。服务端只响应当前回合处于 `error` 记录（或已在运行的同回合预测）的重试：用存储层的 `store.retry` 在原键上把旧记录重置为干净的 `pending`（绕过普通 `begin` 的幂等拒绝，普通 `turn/end` 等回合事件仍走幂等 `begin`），并由 `state.predictRuns` 复用在途 Promise，避免并发点击重复请求模型。重试成功写入 `ready` 并按现有 ghost 展示；再次失败仍落盘 `error`，界面保留「重试」入口。非错误结果不会被重试覆盖。输入和切换会话只收起建议。新回合开始时，宿主会取消同一会话上一轮的预测。Tab 只接受编辑器里的当前候选，不接管输入框控件上的焦点遍历。

### 增强提示词

宿主把增强指令和草稿放入末尾的 `<system-reminder>`。无会话或空白会话使用独立请求。双跟随时，历史会话尚未载入就通过 `sessionData.open` 只读打开，再用运行内核在内存副本上恢复消息及工具历史。恢复不会激活会话或写回日志。

若历史无法读取、主请求头缺失或末尾工具调用只返回了部分结果，双跟随增强会拒绝请求。模型意外要求调用工具时，宿主丢弃工具调用，只在原增强指令末尾补充禁止工具的要求，保留会话前缀并重试一次。

```
有会话历史：messages = [...sessionPrefix, user(<system-reminder>...systemTemplate + userTemplate...</system-reminder>)]（不覆盖 system，携带 tools/toolHistory）
无会话历史：messages = [user(userTemplate.replace("{input}", draft))], system = systemTemplate
```

流里通过标签过滤器剥离 `<rewritten_prompt>` 外壳后实时转发 `text-delta`，最后发 `done { text }`；模型失败、超时、取消、截断都发 `error { code }`。首轮结束后先在本地做校验与无损修复（剥离包在 `/` 或 `@` 引用外的反引号、补回紧贴标点前的空格）；若仍存在结构缺失（缺少 `<rewritten_prompt>` 标签、正文为空）或丢字/缩短 `@` 路径与 `/` 命令，则采用追加式重试（保留首轮配置和全部输入消息），追加首轮 `assistant` 输出与结构化错误反馈，最多让模型自我修正 1 轮。每次 attempt 都会重新 `ctx.llm.prepareCall`，同一个 prepared call 只 `stream()` 一次；重试前宿主发 `reset` 事件让预览清空重来。

点击增强后客户端立即打开预览面板（默认位于页面顶部，可拖拽），收到 `delta` 就逐字追加；流式期间操作区显示「停止」，点击会中止请求、关闭预览并提示「增强提示词已取消」，原稿保持不变。收到完整结果后核对当前会话、输入阶段和草稿修订，再显示「关闭 / 复制增强结果 / 替换草稿」；替换通过 `inputActions.setDraft` 写入增强文本、关闭预览并尝试把焦点还给输入框，草稿含 `@` 引用 chip 或附件时同样可以替换。宿主当前只接收纯文本，草稿中的 `@` 引用会被替换成纯文本，因此结果面板在草稿含 `@` 引用时会显示一行提示；该替换合并进宿主撤销历史，不是独立的一步。等待期间改动草稿时关闭预览并提示重试，切换会话时取消旧请求；模型错误、截断、取消也都会关闭预览并回到原稿。

### 配置卡

配置卡从 `/enhance-prompt/settings` 读取当前值、默认值、范围和可选思考强度。「启用输入预测」使用 `@deepseek-ai/dsh-client-ui-primitives` 的共享 `Switch`（`config-controls` 检查允许的来源与无自定义样式写法）。

模型目录不再在打开配置卡时无条件请求 `/enhance-prompt/models`（该宿主路由会对全部 provider 并发 `listModels`）。客户端通过 `ctx.get('modelDirectories')` 软查询宿主已加载的共享模型目录服务（不新增硬 `inject` 依赖）：有缓存快照时直接映射为现有分组结构并订阅 `catalogState` 更新，必要时调用 `readCatalog()` 只读取或加入已有共享加载。若服务不可用或缓存尚未就绪，菜单按钮保持可点击并默认显示当前已保存值，只在用户首次打开模型下拉或点击模型加载失败「重试」时才按需请求 `/enhance-prompt/models`（宿主路由侧仍保留 8 秒 `listModelsCached`）。保存时增强组提交 `provider`、`model` 和 `reasoningEffort`，输入预测组还提交 `enabled`（布尔）和 `maxSuggestions`（1–5，默认 1）。保存成功后通过页面内订阅和 `localStorage` 变更戳通知其他页面。

## 模型体验

**增强**优先复用主会话请求前缀。

- 指令内容复用同一套 `templates/enhance-prompt-system.txt` 与 `templates/enhance-prompt-user.txt`（与 Raycast 插件保持逐字节一致）：将 `<user_draft>` 隔离为待改写原始数据，要求只扩写不续写、口语升级为专业概念名、按复杂度自动排版、逐字符保留 `/` 命令与 `@` 完整路径及前后空格，并以 `<rewritten_prompt>...</rewritten_prompt>` 输出；复用主会话前缀时追加为末尾 `<system-reminder>` 并附加只读背景/禁用工具兼容提示。
- 默认跟随会话的模型和思考强度。显式指定档位或模型时才按可用档位回退。复用同一模型的会话前缀时沿用会话输出限制，独立增强或切换到其他模型时默认上限为 1000 tokens。

**预测**复用主会话前缀，不写会话：

- `next` 的末尾预测指令要求按对话语言预测用户最可能发送的单条下一条消息，从最新消息开始聚焦，最新消息不足以推断时再逐步向前扩展上下文；用 `<candidate>...</candidate>` 包住每个候选（最多 `maxSuggestions` 条，为同一条消息的不同备选，严禁写入助手回复或多轮模拟对话）：候选是完整的用户消息，保留换行、列表与 Markdown，不限制词数或字符数；未用标签包裹时，整段文本作为一条候选。
- 预测沿用主会话的 system、tools、toolHistory 与派生消息，然后在末尾追加预测指令。默认沿用主会话模型和思考强度，默认只返回 1 个候选，可在配置卡中修改候选数量（1–5）。

## 限制

- 增强结果可在预览中复制或替换草稿（草稿含 `@` 引用 chip 或附件时同样可替换；`@` 引用 chip 会变成纯文本，结果面板会提示，且替换不是独立撤销步）。预测采纳通过 `insertText` 追加后缀。
- 增强期间可以点预览里的「停止」中止请求；切会话、组件卸载、页面关闭和超时仍会自动中止请求。关闭流式预览（含按 Escape）同样会取消在途请求。
- 等待增强期间草稿被改动时不覆盖，这次模型调用白花。
- 输入预测现在是 profile 级开关，不再按浏览器本地生效；关掉后宿主不再为新回合触发预测，所有页面也不再显示建议。
- 输入预测只在普通主会话可用：子代理会话不触发预测、读取预测接口只返回空结果，前端也不轮询或渲染建议。
- 草稿不是候选开头时收起建议；草稿里有 `@` 引用等非纯文本内容时不显示，避免副本与真实排版错位。
- 预测请求会读取完整会话前缀；长上下文下 cache read 成本仍随上下文长度增长。默认沿用主会话的高思考强度时，预测可能比原来的最低档更慢、更贵。
- 关掉「输入预测」后，助手消息结束不再触发预测。
- 增强按钮只在草稿非空时渲染；草稿清空后按钮隐藏，不给一个不能点的灰图标。
- 如果 Codex UI 或其他插件自带一份输入预测，仍可能出现第二个幽灵；本插件不探测、也不自动关闭别的插件，关掉其中一个即可。
- 增强的 system 模板基于上游原版演进，已重写核心原则与 few-shot 示例（强调只扩写不续写、口语转专业术语、按复杂度分点以及逐字符保留 `/`、`@` 路径及前后空格）。
- 极短输入（例如 `ui`）仍可能被增强模型扩写成英文；语言锁定只是模板里的指令。
- 增强的「800 字符左右」只是模板指令。若模型因达到有效输出上限而停止，整次增强失败。
- 预测历史每个 session 只保留最近 20 回合；更早回合的结果不能再从 `/enhance-prompt/prediction` 读回。浏览器轮询采用 500ms 起、逐次翻倍、封顶 8s 的退避，累计约 150 秒或达到 300 次上限后显示「预测请求错误」，不会永远停在「正在预测中……」；后台标签页不轮询。
- 预测命中 `max-tokens` 时保留到最后一个完整行，被截断的 `<candidate>` 标签不会展示半截候选；增强命中时整次失败。

## 验证

```sh
cd plugins/dsh-enhance-prompt && pnpm check
```

`check` 先运行 `node build.mjs` 重新生成 `lib/client.js`（把 `upstream/client.mjs` 源码与共享控件 CSS 包装为浏览器 bundle，并清理旧路径 `upstream/client.js`），再跑六组 `node:test`（共 158 项测试）。双跟随测试覆盖完整配置、预备调用配置变化、跨轮竞争、只读历史回放、工具结果不全和两类重试。

- `templates.test.mjs`：两份增强模板的 sha256 与字节数、占位符替换、trim/剥引号、合并配置的默认值与钳制、推理档位回退、错误分类、模型路线优先级。
- `host.test.mjs`：增强路由的匿名 401、非 owner 403 且业务回调未执行、owner 流式成功、会话模型回退、`max-tokens` 不写半截、provider 错误分类、超时、缺少模型、客户端断开中止、请求形状校验；测试替身按真实契约对同一 prepared call 的第二次 `stream()` 抛 `INVALID_PREPARED_CALL`，覆盖自动修复重新 `prepareCall`、前缀不变、`reset` 事件以及修复准备失败的错误事件。
- `predict.test.mjs`：只保留状态路由的断言、持久化状态接口的 owner 校验与请求校验、手动重试成功/再次失败/并发去重/非错误忽略、单数提示词约束、最新消息聚焦指令、当前回合校验（不返回回合号大于当前回合的记录）、会话缺失与无模型路线、候选清理、完整前缀与末尾指令、预测档位（含 `xhigh`）与终止原因、`assistant/message` 落定即触发且只触发一次、关闭开关、错误状态落盘、无 Web 服务的 headless 组合及 `turn-stopping` 外部 signal 取消与监听清理。
- `prediction-store.test.mjs`：按 `sessionId + turn` 的幂等写入、`retry` 原位替换错误记录且拒绝覆盖 `pending`、重新打开读取最新结果、过期 `pending` 恢复为无建议并保留中断原因、按 session 的最新索引、最近 20 回合保留与 KV 删除、旧记录键兼容、KV 后端选择与脏记录清理。
- `settings.test.mjs`：设置读写合并、`{ values, defaults, ranges, efforts }` 响应形状、数值/字段/模型校验、`xhigh` 放行、旧 `predict.nextEnabled` 迁移与保存清理、模型目录失败、非 owner、缺 configEditor、写入失败。
- `client.test.mjs`：三处座位注册（预测幽灵、增强按钮、配置卡）、增强四态、HoverCard 包装与回退、流式预览逐字追加与修复 `reset`、停止、复制、替换草稿（引用/附件也可替换，含引用时显示提示）、草稿变更与错误处理、SSE 解析、首行 Switch 草稿保存、`modelDirectories` 缓存优先与下拉惰性加载、错误重试按钮独立渲染与成功/失败分支、`model-unavailable` 的「配置模型」入口与无 `pluginNavigation` 时隐藏、配置控件和提交字段校验、设置快照发布、预测轮询退避/上限/隐藏暂停、预测快照、快照合并、显示推导、候选快捷键提示、副本复制的排版属性、插件改名后的中文文案、错误文案。

## 上游

增强模板最初参考 CodeBuddy CN 1.122.1（扩展 `Tencent-Cloud.coding-copilot` 5.0.0），现已按第一性原理重构精简（去除了重复的语言复读、词表硬编码与冲突角色设定），两份模板当前校验值如下：

| 文件 | 字节 | sha256 |
| --- | --- | --- |
| `enhance-prompt-system.txt` | 4890 | `3027ed126351f561b7f53f0186451c085573eea696c633265d87f25a0fa9c7bc` |
| `enhance-prompt-user.txt` | 170 | `3d8919d12f48cf22660429abccae6d59e14d4d6001031d4580021431c0a2404c` |

输入预测部分取自 [`Stijnus/dsh-composer-predictions`](https://github.com/Stijnus/dsh-composer-predictions) npm 包 `dsh-composer-predictions@1.3.1`，MIT 许可，版权归上游贡献者。取用并改写的产物是宿主的预测引擎与浏览器幽灵逻辑，源码分别在 `upstream/predict.js` 和 `upstream/client.mjs` 里（`upstream/` 只放被 git 跟踪的宿主源码与 `client.mjs` 客户端源码；构建生成的浏览器 bundle 输出到 gitignored 的 `lib/client.js`，`package.json` 的 `exports["./client"]` 与 `files` 指向并打包该产物，源文件与生成物不再同目录混放），接口从旧的 `/composer-prediction/*` 收敛为宿主触发、浏览器读取 `/enhance-prompt/prediction` 状态；旧的 `/enhance-prompt/predict` 与 `/enhance-prompt/predict/v2` 入口已删除。配置并入统一的 `predict` 段，设置 UI 重写为插件页配置卡，移除了 Codex UI 冲突探测、按浏览器本地开关和星级推广。

上游许可是 MIT，版权声明为 `Copyright (c) 2026 dsh-composer-predictions contributors`。全文如下：

```
MIT License

Copyright (c) 2026 dsh-composer-predictions contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

增强模板文本的许可仍归 CodeBuddy 原发布方；插件的 MIT 许可覆盖本仓库代码和从 `dsh-composer-predictions` 继承的部分。
