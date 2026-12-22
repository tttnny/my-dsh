# @lynn123411/dsh-enhance-prompt — 输入区增强

输入框里的三件事：实时把输入中的 Markdown 渲染成富文本；助手消息结束后建议下一句；有草稿时，点模型选择器左侧的六芒星按钮把当前草稿改写成更完整的提示词。界面显示名是「输入区增强」，npm 包名与 Loader id 保持兼容。

## 概述

这个插件把原来的 `dsh-composer-predictions` 和 `dsh-enhance-prompt` 合成一个包，覆盖输入框里的三条增强路径：

- **Markdown 实时渲染**：在 Composer 里直接输入 Markdown，形成 `# 标题`、`- 列表`、`**粗体**`、`` `code` ``、`> 引用` 等语法时，编辑区就地切换为 Tiptap 富文本编辑器，显示标题、列表、粗体等效果并继续可编辑；发送时仍提交 Markdown 源文本。草稿里有 `@` 引用、引用消息或附件时不启用。
- **输入预测**：助手消息一结束就在空输入框里给出下一句建议，默认只预测 1 条候选。Tab 采纳当前候选；有多个候选时 Alt+↓ / Alt+↑ 换候选。只补全草稿，不发送消息。
- **增强提示词**：有草稿时，点输入框右下角、模型选择器左侧的六芒星按钮。增强期间结果在输入框旁流式预览，可随时停止；完成后可复制或替换草稿。原稿在替换前保持不动。草稿为空时按钮不显示。结果弹窗默认出现在页面顶部。

三种功能都只改草稿，不写会话历史，也不碰附件。Markdown 渲染完全在浏览器本地完成，不调用模型、不改变发送的 Markdown 文本；模型辅助调用走宿主 `ctx.llm`，浏览器只向同源宿主路由读取状态，没有第二份凭据。输入预测由宿主在助手消息结束时触发并持久化，浏览器刷新、关闭页面或无界面运行都不会打断宿主侧的预测。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-enhance-prompt
```

这条命令把包写进 profile 的 `dependencies` 与 `dsh.profile.bundles`。包内 `cordis.patch.yml` 插入一条根层 Loader 行（`id: enhance-prompt`），同一条行同时装载宿主半边和浏览器半边。

输入预测默认开启，增强提示词由输入框按钮触发。Markdown 实时渲染不需要配置：在纯文本草稿里输入可识别的 Markdown 语法时自动启用。

在**插件 → 输入区增强**下分别配置「输入预测」和「增强提示词」。

## 配置

配置卡按「输入预测」和「增强提示词」分组：输入预测组设置模型、思考强度和候选数量，增强提示词组设置模型和思考强度。两项默认跟随当前会话。指定其他模型或思考强度可能无法复用前缀缓存，单次调用成本可能升高。

下表列出宿主支持的配置。页面保存和恢复默认值只涉及模型、思考强度与候选数量，其余参数由宿主配置管理。

| 字段 | 默认 | 范围 | 说明 |
| --- | --- | --- | --- |
| `predict.enabled` | true | 布尔 | 输入预测开关。关掉后不再请求，也不再显示下一句建议。 |
| `predict.provider` / `predict.model` | `""` / `""` | 字符串 | 预测模型。两个都空表示跟随当前会话；只填一个不会被接受。 |
| `predict.maxOutputTokens` | 220 | 16–4096 | 切换到其他模型时的输出上限。同模型复用前缀时沿用主请求的 `maxTokens`。 |
| `predict.timeoutMs` | 20000 | 1000–120000 | 单次预测调用超时，含模型准备。ACP 等待同会话的时间线或增强请求另计，最多 25 秒。 |
| `predict.maxSuggestions` | 1 | 1–5 | 一次返回的候选数。 |
| `predict.reasoningEffort` | `""` | 空 / `off` / `minimal` / `low` / `medium` / `high` / `xhigh` / `max` | 空表示跟随主会话的思考强度；指定值会覆盖。 |
| `enhance.provider` / `enhance.model` | `""` / `""` | 字符串 | 增强模型。两个都空表示跟随当前会话。 |
| `enhance.timeoutMs` | 20000 | 500–120000 | 单次增强超时。 |
| `enhance.maxOutputTokens` | 1000 | 64–4096 | 独立增强或切换到其他模型时的输出上限。同模型复用前缀时沿用主请求限制。 |
| `enhance.minTextLength` | 1 | 1–10000 | 送模型前的最短字符数。按钮本身只按「全空」置灰。 |
| `enhance.reasoningEffort` | `""` | 空 / `off` / `minimal` / `low` / `medium` / `high` / `xhigh` / `max` | 空表示跟随当前会话的思考强度。`xhigh` 对应 rc.2 模型目录可声明的档位。 |

配置保存在 patch 行 `id: enhance-prompt` 的 `config` 里。除了配置卡，也可以直接改插件自己的 `cordis.patch.yml`，或在 profile 的 `cordis.patch.yml` 里用同一个 id 覆盖 `config`，然后重组 profile。

保存失败时保留草稿。旧配置中的 `predict.nextEnabled: false` 会迁移为 `predict.enabled: false`。

## 实现

### 装配

一条根层 Loader 行同时装载两个半边：

- 宿主半边注册四条同源路由：`POST /enhance-prompt/v1`（增强，SSE）、`POST /enhance-prompt/prediction`（持久化预测状态）、`GET/POST /enhance-prompt/settings`、`GET /enhance-prompt/models`。旧的 `/enhance-prompt/predict` 与 `/enhance-prompt/predict/v2` 路由及其 SSE 辅助函数已删除。
- 浏览器半边注册两个 `conversation.input.overlay`（下一句建议的幽灵 `enhance-prompt-prediction`，以及 Markdown 实时编辑器 `enhance-prompt-markdown`，`order: 20`）、`conversation.input.right`（增强按钮，`order: -10`，在模型选择器之前）和 `plugins.bundle.config`（key 是包名，配置卡）。`dsh.client.inject` 声明 `@deepseek-ai/dsh-client-ui-primitives`，用 rc.2 的 `HoverCard` 包住增强按钮显示标签、忙碌/禁用原因与配置入口提示；按钮仍保留 `aria-label` 与原生 `title` 兜底，原语不可用时退回普通按钮。

宿主路由都要求 owner：`ctx.connection.admit(request)` 拒绝匿名与非 owner，被拒时不会走到模型调用。预测与增强共用同一份 `state.options`，配置保存时同步替换，后续请求立即用新值。

没有 `webServer` 的组合（例如 `headless` profile）会跳过全部 HTTP 路由，只保留宿主侧的回合事件监听、预测调用和持久化；因此无头模式不需要浏览器，也不会因为缺少路由服务而启动失败。

### 双跟随的前缀约定

增强和预测分别标记为 `prompt-enhance` 和 `prompt-predict`。使用本地 Antigravity ACP 时，已有对话的辅助任务及官方 `timeline-report` 基础报告通过 `session/fork` 复用母会话，只追加辅助指令。生成期间同一会话的请求排队，工具只展示签名，无法执行。若源会话已释放、路由变化或历史不匹配，停止该请求，避免全量重放。无历史的首次增强、仅含子报告的汇总和独立格式修复没有可复用的聊天前缀。实际缓存读数以 `agy` 上报为准。

预测和增强的模型、思考强度都选「跟随会话」时，各自以最近一次主请求的 `request/header` 为准。尚未发出主请求的选择器变更没有对应缓存。

- 两条路径都沿用完整的 `header.config`，包括模型、思考强度、温度、输出上限和 `stop`。不执行档位回退。若 `prepareCall` 解析出的配置不一致，停止调用。
- 消息来自当前 `deriveMessages()`，会话 ID、工具声明和 `toolHistory()` 沿用主会话。辅助指令只加在尾部。压缩或消息投影改变了历史时，以内核当前派生结果为准。
- 这些约束保证插件发给 DSH 的请求形状。实际命中取决于适配器序列化、网关路由、缓存保留时间和服务端分块。旧会话首次调用可能按全量输入计费。
- 用 Magpie 核验时，对齐 `session`、`model`、`effort`、时间和端点。对输入与缓存分列的记录，缓存读取占比为 `cache_read_tokens / (input_tokens + cache_read_tokens + cache_write_tokens)`。重复增强还可能复用增强模板，不能据此单独证明主请求前缀相同。

### Markdown 实时渲染

Composer 原本是纯文本 Lexical 输入框。浏览器半边在 `conversation.input.overlay` 里多注册一个 `enhance-prompt-markdown`：当输入阶段是 `plain`、草稿能识别为 Markdown，并且没有 `@` 引用、引用消息或附件时，在 `document.body` 上创建一个与 `[data-composer-input]` 同位置、同宽、同字体排版的覆盖层，挂载 Tiptap 编辑器并加载 Markdown 扩展。原编辑器用 `visibility: hidden` 保留布局；覆盖层随内容变高时同步撑高原编辑器的 `minHeight`，退出时恢复。

- Tiptap 使用 StarterKit（标题、粗体/斜体/删除线、列表、引用、代码、代码块、分隔线、链接等）、Markdown、TaskList/TaskItem 与 TableKit。`upstream/markdown-editor.mjs` 是入口源码，`build.mjs` 把预先打包的 `upstream/markdown-editor.bundle.js` 内嵌进 `upstream/client.js`，运行时不再加载外部脚本。
- 草稿出现有内容的 Markdown 块（如 `# 标题`）或完整行内语法（`**粗体**`、`*斜体*`、`` `code` ``、链接）才启用；列表例外：`- `、`* `、`+ `、`1. ` 这类列表标记一输入就立即出现项目符号或编号，已有文字后另起一行的空列表标记也一样。空标题 `# ` 仍留在原输入框，等有文字后再加载。实现上，空列表标记会直接合成一个空的 bulletList/orderedList 节点。
- Tiptap 每次文档更新后 `getMarkdown()` 并用 `inputActions.setDraft()` 写回 DSH 草稿；只改变选区的更新（包括初始 `focusEnd`）不回写。`getMarkdown()` 会去掉末尾空段产生的换行，所以退格删除列表标记后会回到普通文本，不会留下多余空段落；非列表段落里 Shift+Enter 产生的行尾硬换行（两个空格加换行）会保留。覆盖层里列表项内按 Shift+Enter 续写下一项（有序、任务列表同样），空项再按 Shift+Enter 退出列表；Enter 始终调 `inputActions.submit()` 发送，Ctrl/Cmd+Enter 也可发送，非列表段落里的 Shift+Enter 换行；草稿变成纯文本或被清空时销毁覆盖层，并把焦点还给原编辑器。外部改写草稿（如替换增强结果）会 `setContent` 同步，切换会话会重建该层。
- 覆盖层里复制或剪切选区会把选择的内容序列化为 Markdown 源码写入 `text/plain`，并清掉 Tiptap 的 `text/html`；全选复制因此得到 Markdown 源码而非渲染后的富文本，剪切还会删除原选区。
- Markdown 实时渲染不调用模型、不写配置；含 `@` 引用、引用消息或附件的草稿不启用，`/` 指令和 `@` 引用等输入触发器仍只在原 Lexical 输入框生效。

### 输入预测

宿主复用主会话的完整请求前缀，并在 history 末尾追加一条 user 预测指令：

- `next`：只在最近一条消息是助手回复时工作；给下一条用户消息建议。
- 前缀由 `session.deriveMessages()`、`session.requestHeader()?.tools` 与 `session.toolHistory()` 组成；不改写 system 消息，也不把预测指令放进 `system` 参数。
- 宿主在助手消息落定时记下会话序号。等待或准备调用期间若序号发生变化，本轮跳过预测；同一轮紧随助手消息的 `step/end`、`turn/end` 与时间线报告不改变对话内容，可继续预测。只有显式配置 `predict.provider` / `predict.model` 时才切换到自定义路由。
- 预测中输入框显示「正在预测中……」；有预测结果时，输入框为空就整句以灰色显示，输入与候选开头一致时只把未输入的后缀以灰色接在后面。草稿非空时要求光标确认在草稿末尾；光标还没落进输入框时按未聚焦处理，所以点进输入框不会让提示闪一下。
- 宿主监听 `session/event`：带正文且没有工具调用的 `assistant/message` 一落定，即在该回合的持久化 KV 存储里先写一条 `pending` 记录，再调用模型；`turn/end` 仍按完成 / 最大 token 的规则兜底（已有记录会挡住重复调用）。结果按 `sessionId + turn` 落盘为 `ready`、`none` 或 `error`。
- 预测过程中关闭浏览器或整个 Web 界面都不影响宿主任务；重新打开页面时会从 `/enhance-prompt/prediction` 读回持久化结果。无头运行同样走宿主事件触发，并在 `agent/turn-stopping` 等待预测落盘，不需要浏览器参与。
- 预测调用超时或模型故障会持久化为 `error`，输入框显示「预测请求错误」。同一 ACP 会话已有时间线或增强请求时，先等待它们结束，再启动预测计时。等候超过 25 秒、进入新一轮或宿主重启中断时，过期预测以 `none` 结束，不自动重发。
- 模型输出按行清理：去编号/项目符号、引号、`user:` 前缀、`NONE`、重复项、提示词自身的标签和任务句。
- 持久化存储按 session 维护最新记录索引，`/prediction` 直接读索引；每个 session 只保留最近 20 回合（`PREDICTION_RETENTION_TURNS`），更老的记录在新结果落盘或启动恢复时从内存和 KV 删除，旧的记录键与记录内容格式仍可读取并在原地更新。

浏览器半边把宿主持久化的快照当作唯一事实来源，只读不改：显示什么完全由「快照 + 草稿 + 光标是否在末尾」推导出来。光标有三种状态：在末尾、不在末尾、未知（选区还没落进输入框）；只有「不在末尾」和「未知」会让非空草稿收起建议。Tab 采纳只把后缀写进草稿，不改任何状态，所以采纳后删掉一个字符或清空草稿，同一条建议会立刻回来。Alt+↓ / Alt+↑ 只改当前候选序号，换回合时归零。

灰色文字不靠量光标来定位：插件在输入框上叠一层与它同盒、同排版的副本，副本里先放一遍不可见的草稿，再接灰色后缀、候选序号和快捷键键帽：多个候选时显示 `Tab / Alt+↓ / Alt+↑`，只有一个候选时只显示 `Tab`，由浏览器自己排版。键帽字号用 em 相对正文缩放并和文字垂直对齐；`Tab`、`Alt+↓`、`Alt+↑` 各自有独立边框，以 `/` 分隔。副本比输入框高时，插件临时把输入框的最小高度撑到副本内容高度，避免折行后的建议被裁掉，视图隐藏时恢复。结果是灰色文字与草稿落在同一条基线上，够长时像真实文字一样折行，输入框滚动时跟着走并裁在可见区域内。副本只复制决定字形位置的排版属性，不改宿主的编辑器节点；输入框里出现 `@` 引用等带盒子的内容时不显示副本。

它只读取宿主持久化状态；`pending` / `waiting` 状态每 500ms 重新读取一次，最多再轮询 300 次，到上限后把快照置为 `error`（输入框以灰色显示「预测请求错误」），不再静默停在「正在预测中……」。页面隐藏时暂停轮询并取消在途请求，回到可见时立即重新拉取一次并重新计数。页面刷新会恢复同一回合已有的建议，绝不会因此再次触发预测。输入和切换会话只收起建议。新回合开始时，宿主会取消同一会话上一轮的预测。Tab 只接受编辑器里的当前候选，不接管输入框控件上的焦点遍历。

### 增强提示词

宿主把增强指令和草稿放入末尾的 `<system-reminder>`。无会话或空白会话使用独立请求。双跟随时，历史会话尚未载入就通过 `sessionData.open` 只读打开，再用运行内核在内存副本上恢复消息及工具历史。恢复不会激活会话或写回日志。

若历史无法读取、主请求头缺失或末尾工具调用只返回了部分结果，双跟随增强会拒绝请求。模型意外要求调用工具时，宿主丢弃工具调用，只在原增强指令末尾补充禁止工具的要求，保留会话前缀并重试一次。

```
有会话历史：messages = [...sessionPrefix, user(<system-reminder>...systemTemplate + userTemplate...</system-reminder>)]（不覆盖 system，携带 tools/toolHistory）
无会话历史：messages = [user(userTemplate.replace("{input}", draft))], system = systemTemplate
```

流里通过标签过滤器剥离 `<rewritten_prompt>` 外壳后实时转发 `text-delta`，最后发 `done { text }`；模型失败、超时、取消、截断都发 `error { code }`。首轮结束后先在本地做校验与无损修复（剥离包在 `/` 或 `@` 引用外的反引号、补回紧贴标点前的空格）；若仍存在结构缺失（缺少 `<rewritten_prompt>` 标签、正文为空）或丢字/缩短 `@` 路径与 `/` 命令，则采用追加式重试（保留首轮配置和全部输入消息），追加首轮 `assistant` 输出与结构化错误反馈，最多让模型自我修正 1 轮。每次 attempt 都会重新 `ctx.llm.prepareCall`，同一个 prepared call 只 `stream()` 一次；重试前宿主发 `reset` 事件让预览清空重来。

点击增强后客户端立即打开预览面板（默认位于页面顶部，可拖拽），收到 `delta` 就逐字追加；流式期间操作区显示「停止」，点击会中止请求、关闭预览并提示「增强提示词已取消」，原稿保持不变。收到完整结果后核对当前会话、输入阶段和草稿修订，再显示「关闭 / 复制增强结果 / 替换草稿」；替换通过 `inputActions.setDraft` 写入增强文本、关闭预览并尝试把焦点还给输入框，草稿含 `@` 引用 chip 或附件时同样可以替换。等待期间改动草稿时关闭预览并提示重试，切换会话时取消旧请求；模型错误、截断、取消也都会关闭预览并回到原稿。

### 配置卡

配置卡从 `/enhance-prompt/settings` 读取当前值、默认值、范围和可选思考强度，从 `/enhance-prompt/models` 读取模型目录。保存时每组提交 `provider`、`model` 和 `reasoningEffort`，输入预测组还提交 `maxSuggestions`（1–5，默认 1）。保存成功后通过页面内订阅和 `localStorage` 变更戳通知其他页面。

## 模型体验

**增强**优先复用主会话请求前缀。

- 指令内容复用同一套 `templates/enhance-prompt-system.txt` 与 `templates/enhance-prompt-user.txt`（与 Raycast 插件保持逐字节一致）：将 `<user_draft>` 隔离为待改写原始数据，要求只扩写不续写、口语升级为专业概念名、按复杂度自动排版、逐字符保留 `/` 命令与 `@` 完整路径及前后空格，并以 `<rewritten_prompt>...</rewritten_prompt>` 输出；复用主会话前缀时追加为末尾 `<system-reminder>` 并附加只读背景/禁用工具兼容提示。
- 默认跟随会话的模型和思考强度。显式指定档位或模型时才按可用档位回退。复用同一模型的会话前缀时沿用会话输出限制，独立增强或切换到其他模型时默认上限为 1000 tokens。

**预测**复用主会话前缀，不写会话：

- `next` 的末尾预测指令要求按对话语言预测用户最可能发的下一条消息，每行一个候选，最多 20 词，不要编号、引号或解释。
- 预测沿用主会话的 system、tools、toolHistory 与派生消息，然后在末尾追加预测指令。默认沿用主会话模型和思考强度，默认只返回 1 个候选，可在配置卡中修改候选数量（1–5）。

## 限制

- Markdown 实时渲染依赖 Tiptap（浏览器本地，不调用模型），只处理没有 `@` 引用、引用消息和附件的纯文本草稿；`/` 指令和 `@` 引用输入仍在原 Lexical 输入框触发。覆盖层里 Enter 发送、普通文本 Shift+Enter 换行，列表项内 Shift+Enter 续写下一项（空项退出列表），Ctrl/Cmd+Enter 发送。
- 增强结果可在预览中复制或替换草稿（草稿含 `@` 引用 chip 或附件时同样可替换）。预测采纳通过 `insertText` 追加后缀。
- 增强期间可以点预览里的「停止」中止请求；切会话、组件卸载、页面关闭和超时仍会自动中止请求。关闭流式预览（含按 Escape）同样会取消在途请求。
- 等待增强期间草稿被改动时不覆盖，这次模型调用白花。
- 输入预测现在是 profile 级开关，不再按浏览器本地生效；关掉后宿主不再为新回合触发预测，所有页面也不再显示建议。
- 草稿不是候选开头时收起建议；草稿里有 `@` 引用等非纯文本内容时不显示，避免副本与真实排版错位。
- 预测请求会读取完整会话前缀；长上下文下 cache read 成本仍随上下文长度增长。默认沿用主会话的高思考强度时，预测可能比原来的最低档更慢、更贵。
- 关掉「输入预测」后，助手消息结束不再触发预测。
- 增强按钮只在草稿非空时渲染；草稿清空后按钮隐藏，不给一个不能点的灰图标。
- 如果 Codex UI 或其他插件自带一份输入预测，仍可能出现第二个幽灵；本插件不探测、也不自动关闭别的插件，关掉其中一个即可。
- 增强的 system 模板基于上游原版演进，已重写核心原则与 few-shot 示例（强调只扩写不续写、口语转专业术语、按复杂度分点以及逐字符保留 `/`、`@` 路径及前后空格）。
- 极短输入（例如 `ui`）仍可能被增强模型扩写成英文；语言锁定只是模板里的指令。
- 增强的「800 字符左右」只是模板指令。若模型因达到有效输出上限而停止，整次增强失败。
- 预测历史每个 session 只保留最近 20 回合；更早回合的结果不能再从 `/enhance-prompt/prediction` 读回。浏览器轮询达到 300 次上限后显示「预测请求错误」，不会永远停在「正在预测中……」；后台标签页不轮询。
- 预测命中 `max-tokens` 时保留到最后一个完整行，这是辅助建议可以接受的降级；增强命中时整次失败。

## 验证

```sh
cd plugins/dsh-enhance-prompt && pnpm check
```

`check` 先运行 `node build.mjs` 重新生成 `upstream/client.js`，再跑六组 `node:test`。双跟随测试覆盖完整配置、预备调用配置变化、跨轮竞争、只读历史回放、工具结果不全和两类重试。

- `templates.test.mjs`：两份增强模板的 sha256 与字节数、占位符替换、trim/剥引号、合并配置的默认值与钳制、推理档位回退、错误分类、模型路线优先级。
- `host.test.mjs`：增强路由的匿名 401、非 owner 403 且业务回调未执行、owner 流式成功、会话模型回退、`max-tokens` 不写半截、provider 错误分类、超时、缺少模型、客户端断开中止、请求形状校验；测试替身按真实契约对同一 prepared call 的第二次 `stream()` 抛 `INVALID_PREPARED_CALL`，覆盖自动修复重新 `prepareCall`、前缀不变、`reset` 事件以及修复准备失败的错误事件。
- `predict.test.mjs`：只保留状态路由的断言、持久化状态接口的 owner 校验与请求校验、会话缺失与无模型路线、候选清理、完整前缀与末尾指令、预测档位（含 `xhigh`）与终止原因、`assistant/message` 落定即触发且只触发一次、关闭开关、错误状态落盘、无 Web 服务的 headless 组合。
- `prediction-store.test.mjs`：按 `sessionId + turn` 的幂等写入、重新打开读取最新结果、过期 `pending` 恢复为无建议并保留中断原因、按 session 的最新索引、最近 20 回合保留与 KV 删除、旧记录键兼容、KV 后端选择与脏记录清理。
- `settings.test.mjs`：设置读写合并、`{ values, defaults, ranges, efforts }` 响应形状、数值/字段/模型校验、`xhigh` 放行、旧 `predict.nextEnabled` 迁移与保存清理、模型目录失败、非 owner、缺 configEditor、写入失败。
- `client.test.mjs`：四处座位注册（预测幽灵、Markdown 实时编辑器、增强按钮、配置卡）、增强四态、HoverCard 包装与回退、流式预览逐字追加与修复 `reset`、停止、复制、替换草稿（引用/附件也可替换）、草稿变更与错误处理、SSE 解析、配置控件和提交字段校验、设置快照发布、预测轮询上限/隐藏暂停、预测快照、快照合并、显示推导、候选快捷键提示、副本复制的排版属性、Markdown 语法识别和 `looksLikeMarkdown` 打包导出、插件改名后的中文文案、错误文案。

## 上游

增强模板最初参考 CodeBuddy CN 1.122.1（扩展 `Tencent-Cloud.coding-copilot` 5.0.0），现已按第一性原理重构精简（去除了重复的语言复读、词表硬编码与冲突角色设定），两份模板当前校验值如下：

| 文件 | 字节 | sha256 |
| --- | --- | --- |
| `enhance-prompt-system.txt` | 4890 | `3027ed126351f561b7f53f0186451c085573eea696c633265d87f25a0fa9c7bc` |
| `enhance-prompt-user.txt` | 170 | `3d8919d12f48cf22660429abccae6d59e14d4d6001031d4580021431c0a2404c` |

输入预测部分取自 [`Stijnus/dsh-composer-predictions`](https://github.com/Stijnus/dsh-composer-predictions) npm 包 `dsh-composer-predictions@1.3.1`，MIT 许可，版权归上游贡献者。取用并改写的产物是宿主的预测引擎与浏览器幽灵逻辑，现在分别在 `upstream/predict.js` 和 `upstream/client.js` 里，接口从旧的 `/composer-prediction/*` 收敛为宿主触发、浏览器读取 `/enhance-prompt/prediction` 状态；旧的 `/enhance-prompt/predict` 与 `/enhance-prompt/predict/v2` 入口已删除。配置并入统一的 `predict` 段，设置 UI 重写为插件页配置卡，移除了 Codex UI 冲突探测、按浏览器本地开关和星级推广。

Markdown 实时渲染的 Tiptap 组合参考本地项目 `raycast_prompt_optimization` 的 `native/editor.js`，使用 Tiptap 3.35.2 的 @tiptap/core、@tiptap/starter-kit、@tiptap/markdown、@tiptap/extension-list、@tiptap/extension-table（MIT 许可，Copyright (c) 2025 Tiptap GmbH）。源码在 `upstream/markdown-editor.mjs`，预打包结果 `upstream/markdown-editor.bundle.js` 内嵌进 `upstream/client.js`。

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
