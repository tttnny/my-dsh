# @lynn123411/dsh-enhance-prompt

输入框里的两种模型辅助：回复结束后建议下一句；有草稿时，点模型选择器左侧的六芒星按钮把当前草稿改写成更完整的提示词。两种功能共用一份插件配置。

## 概述

这个插件把原来的 `dsh-composer-predictions` 和 `dsh-enhance-prompt` 合成一个包，覆盖输入框里的两条辅助路径：

- **输入预测**：回合结束后在空输入框里给出下一句建议，一个开关控制。Tab 采纳当前候选，Alt+↓ / Alt+↑ 换候选，Escape 关闭。只补全草稿，不发送消息。
- **增强提示词**：有草稿时，点输入框右下角、模型选择器左侧的六芒星按钮。增强期间结果在输入框旁流式预览，可随时停止；完成后可复制或替换草稿。原稿在替换前保持不动；草稿含 `@` 引用或附件时禁用替换并说明原因。草稿为空时按钮不显示。

两种功能都只改草稿，不写会话历史，也不碰附件。模型调用走宿主 `ctx.llm`，浏览器只向同源宿主路由读取状态，没有第二份凭据。输入预测由宿主在回合结束时触发并持久化，浏览器刷新、关闭页面或无界面运行都不会打断宿主侧的预测。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-enhance-prompt
```

这条命令把包写进 profile 的 `dependencies` 与 `dsh.profile.bundles`。包内 `cordis.patch.yml` 插入一条根层 Loader 行（`id: enhance-prompt`），同一条行同时装载宿主半边和浏览器半边。

插件没有 bundle 级的总开关：启用 bundle 就出现按钮和预测。输入预测在插件详情页的配置卡里有一个开关；增强提示词靠按钮触发，没有额外开关。

在**插件 → 增强提示词与输入预测**下分别配置「输入预测」和「增强提示词」。

## 配置

配置卡分「输入预测」与「增强提示词」两节，保存后立即生效，不需要重启。输入预测的开关在节标题右侧；关掉后不再请求，也不再显示建议。超时、输出上限、候选数等放在每节的「高级设置」折叠区。字段默认值、数值范围与思考档位由宿主 `GET /enhance-prompt/settings` 随 `{ values, defaults, ranges, efforts }` 一并返回，配置卡只按这份元数据渲染和校验，不再在客户端手抄一份常量。

| 字段 | 默认 | 范围 | 说明 |
| --- | --- | --- | --- |
| `predict.enabled` | true | 布尔 | 输入预测开关。关掉后不再请求，也不再显示下一句建议。 |
| `predict.provider` / `predict.model` | `""` / `""` | 字符串 | 预测模型。两个都空表示跟随当前会话；只填一个不会被接受。 |
| `predict.maxOutputTokens` | 220 | 16–4096 | 自定义预测模型时的输出上限；跟随会话时沿用主会话请求的 `maxTokens`。 |
| `predict.timeoutMs` | 20000 | 1000–120000 | 单次预测超时。 |
| `predict.maxSuggestions` | 3 | 1–5 | 一次返回的候选数。 |
| `predict.reasoningEffort` | `""` | 空 / `off` / `minimal` / `low` / `medium` / `high` / `xhigh` / `max` | 空表示跟随主会话的思考强度；指定值会覆盖。 |
| `enhance.provider` / `enhance.model` | `""` / `""` | 字符串 | 增强模型。两个都空表示跟随当前会话。 |
| `enhance.timeoutMs` | 20000 | 500–120000 | 单次增强超时。 |
| `enhance.maxOutputTokens` | 1000 | 64–4096 | 输出上限；命中时整次失败，不写半截。 |
| `enhance.minTextLength` | 1 | 1–10000 | 送模型前的最短字符数。按钮本身只按「全空」置灰。 |
| `enhance.reasoningEffort` | `"off"` | 空 / `off` / `minimal` / `low` / `medium` / `high` / `xhigh` / `max` | 默认关闭思考；空表示跟随模型默认。`xhigh` 对应 rc.2 模型目录可声明的档位。 |

配置保存在 patch 行 `id: enhance-prompt` 的 `config` 里。除了配置卡，也可以直接改插件自己的 `cordis.patch.yml`，或在 profile 的 `cordis.patch.yml` 里用同一个 id 覆盖 `config`，然后重组 profile。

配置卡会校验数值范围、思考档位和模型路线：模型必须在宿主当前目录里，只填 provider 或 model 会被拒绝。有修改时，保存栏会保持可见。保存时若数值超出范围，页面会展开对应分组，定位到首个错误并显示有效范围。保存失败会保留草稿，不覆盖上一次成功保存的配置。旧配置键 `predict.nextEnabled` 已移除：插件启动时会为仍保存该键的 profile 做一次内存迁移（`nextEnabled: false` 时迁移为 `predict.enabled: false`，保持原来的关闭状态），下一次保存配置会删掉旧键并只写 `predict.enabled`；若无法保存，请在配置卡里确认输入预测开关或手动改为 `predict.enabled`。

## 实现

### 装配

一条根层 Loader 行同时装载两个半边：

- 宿主半边注册四条同源路由：`POST /enhance-prompt/v1`（增强，SSE）、`POST /enhance-prompt/prediction`（持久化预测状态）、`GET/POST /enhance-prompt/settings`、`GET /enhance-prompt/models`。旧的 `/enhance-prompt/predict` 与 `/enhance-prompt/predict/v2` 路由及其 SSE 辅助函数已删除。
- 浏览器半边注册 `conversation.input.overlay`（下一句建议的幽灵）、`conversation.input.right`（增强按钮，`order: -10`，在模型选择器之前）和 `plugins.bundle.config`（key 是包名，配置卡）。`dsh.client.inject` 声明 `@deepseek-ai/dsh-client-ui-primitives`，用 rc.2 的 `HoverCard` 包住增强按钮显示标签、忙碌/禁用原因与配置入口提示；按钮仍保留 `aria-label` 与原生 `title` 兜底，原语不可用时退回普通按钮。

宿主路由都要求 owner：`ctx.connection.admit(request)` 拒绝匿名与非 owner，被拒时不会走到模型调用。预测与增强共用同一份 `state.options`，配置保存时同步替换，后续请求立即用新值。

没有 `webServer` 的组合（例如 `headless` profile）会跳过全部 HTTP 路由，只保留宿主侧的回合事件监听、预测调用和持久化；因此无头模式不需要浏览器，也不会因为缺少路由服务而启动失败。

### 输入预测

宿主复用主会话的完整请求前缀，并在 history 末尾追加一条 user 预测指令：

- `next`：只在最近一条消息是助手回复时工作；给下一条用户消息建议。
- 前缀由 `session.deriveMessages()`、`session.requestHeader()?.tools` 与 `session.toolHistory()` 组成；不改写 system 消息，也不把预测指令放进 `system` 参数。
- 默认沿用主会话的模型、思考强度与 `maxTokens`；只有显式配置 `predict.provider` / `predict.model` 时才切换到自定义路由。
- 预测中输入框显示「正在预测中……」；有预测结果时，输入框为空就整句以灰色显示，输入与候选开头一致时只把未输入的后缀以灰色接在后面。草稿非空时要求光标确认在草稿末尾；光标还没落进输入框时按未聚焦处理，所以点进输入框不会让提示闪一下。
- 宿主监听 `session/event` 的 `turn/end`，为每个完成的回合在持久化 KV 存储里先写一条 `pending` 记录，再调用模型；结果按 `sessionId + turn` 落盘为 `ready`、`none` 或 `error`。同一回合的 `turn/end` 重复到达时，第二次会被已有记录挡住，因此最多只触发一次预测。
- 预测过程中关闭浏览器或整个 Web 界面都不影响宿主任务；重新打开页面时会从 `/enhance-prompt/prediction` 读回持久化结果。无头运行同样走宿主事件触发，不需要浏览器参与。
- 预测请求失败时持久化为 `error` 状态，输入框以灰色显示「预测请求错误」。
- 模型输出按行清理：去编号/项目符号、引号、`user:` 前缀、`NONE`、重复项、提示词自身的标签和任务句。
- 持久化存储按 session 维护最新记录索引，`/prediction` 直接读索引；每个 session 只保留最近 20 回合（`PREDICTION_RETENTION_TURNS`），更老的记录在新结果落盘或启动恢复时从内存和 KV 删除，旧的记录键与记录内容格式仍可读取并在原地更新。

浏览器半边把宿主持久化的快照当作唯一事实来源，只读不改：显示什么完全由「快照 + 草稿 + 光标是否在末尾 + 是否按过 Escape」推导出来。光标有三种状态：在末尾、不在末尾、未知（选区还没落进输入框）；只有「不在末尾」和「未知」会让非空草稿收起建议。Tab 采纳只把后缀写进草稿，不改任何状态，所以采纳后删掉一个字符或清空草稿，同一条建议会立刻回来。Escape 记下「这一回合、这份草稿」不再显示，草稿一变就恢复。Alt+↓ / Alt+↑ 只改当前候选序号，换回合时归零。

灰色文字不靠量光标来定位：插件在输入框上叠一层与它同盒、同排版的副本，副本里先放一遍不可见的草稿，再接灰色后缀、候选序号和 Tab 键帽，由浏览器自己排版。结果是灰色文字与草稿落在同一条基线上，够长时像真实文字一样折行，输入框滚动时跟着走并裁在可见区域内。副本只复制决定字形位置的排版属性，不改宿主的编辑器节点；输入框里出现 `@` 引用等带盒子的内容时不显示副本。

它只读取宿主持久化状态；`pending` / `waiting` 状态每 500ms 重新读取一次，最多再轮询 300 次，到上限后把快照置为 `error`（输入框以灰色显示「预测请求错误」），不再静默停在「正在预测中……」。页面隐藏时暂停轮询并取消在途请求，回到可见时立即重新拉取一次并重新计数。页面刷新会恢复同一回合已有的建议，绝不会因此再次触发预测。输入、会话切换或回合开始只收起幽灵，不会中止宿主的预测任务。Tab 只接受编辑器里的当前候选，不接管输入框控件上的焦点遍历。

### 增强提示词

宿主校验请求、长度和模型路线后，优先参考输入预测的方式复用当前会话的完整前缀（`session.deriveMessages()`、`session.requestHeader()?.tools`、`session.toolHistory()`、`sessionId`），不改写主会话 `system`，把内置增强指令（`templates/enhance-prompt-system.txt` + `templates/enhance-prompt-user.txt`）与少量只读上下文/禁用工具兼容提示包在 `<system-reminder>` 中追加到末尾，以命中主会话 Prefix Cache；若无会话、空白新会话或末尾存在未完成工具调用，则自动回退为独立请求：

```
有会话历史：messages = [...sessionPrefix, user(<system-reminder>...systemTemplate + userTemplate...</system-reminder>)]（不覆盖 system，携带 tools/toolHistory）
无会话历史：messages = [user(userTemplate.replace("{input}", draft))], system = systemTemplate
```

流里通过标签过滤器剥离 `<rewritten_prompt>` 外壳后实时转发 `text-delta`，最后发 `done { text }`；模型失败、超时、取消、截断都发 `error { code }`。首轮结束后先在本地做校验与无损修复（剥离包在 `/` 或 `@` 引用外的反引号、补回紧贴标点前的空格）；若仍存在结构缺失（缺少 `<rewritten_prompt>` 标签、正文为空）或丢字/缩短 `@` 路径与 `/` 命令，则采用极简追加式循环（append-only，保持 `system` 与首条 `user` 逐字节不变以命中服务端 Prefix Cache），追加首轮 `assistant` 输出与结构化错误反馈，最多让模型自我修正 1 轮。每次 attempt 都会重新 `ctx.llm.prepareCall`，同一个 prepared call 只 `stream()` 一次；重试前宿主发 `reset` 事件让预览清空重来。

点击增强后客户端立即打开预览面板，收到 `delta` 就逐字追加；流式期间操作区显示「停止」，点击会中止请求、关闭预览并提示「增强提示词已取消」，原稿保持不变。收到完整结果后核对当前会话、输入阶段和草稿修订，再显示「关闭 / 复制增强结果 / 替换草稿」；替换通过 `inputActions.setDraft` 写入增强文本、关闭预览并尝试把焦点还给输入框。草稿含 `@` 引用 chip 或附件时禁用替换并显示原因，保留复制。等待期间改动草稿时关闭预览并提示重试，切换会话时取消旧请求；模型错误、截断、取消也都会关闭预览并回到原稿。

### 配置卡

配置卡是插件页面里的一个 React 组件，自己读 `/enhance-prompt/settings` 与 `/enhance-prompt/models`，保存时把两节完整值 POST 回去。GET/POST 的响应形状是 `{ values, defaults, ranges, efforts }`：配置卡用 `values` 生成表单、用 `defaults` 恢复默认值、用 `ranges` 渲染数值上下界与校验、用 `efforts` 渲染思考档位（含 `xhigh`），不再保存一份客户端默认值；服务端保存校验也使用 `config.js` 里的同一份常量和档位白名单。它不在浏览器本地存一份开关：所有页面、所有标签页读的是 profile 里的同一份配置。保存成功后通过页面内订阅和 `localStorage` 变更戳让输入框里的预测立即换用新值。

## 模型体验

**增强**优先复用主会话完整前缀缓存（空白会话或无会话时回退独立单次请求）：

- 指令内容复用同一套 `templates/enhance-prompt-system.txt` 与 `templates/enhance-prompt-user.txt`（与 Raycast 插件保持逐字节一致）：将 `<user_draft>` 隔离为待改写原始数据，要求只扩写不续写、口语升级为专业概念名、按复杂度自动排版、逐字符保留 `/` 命令与 `@` 完整路径及前后空格，并以 `<rewritten_prompt>...</rewritten_prompt>` 输出；复用主会话前缀时追加为末尾 `<system-reminder>` 并附加只读背景/禁用工具兼容提示。
- 默认 `reasoningEffort: "off"`，输出上限 1000 tokens；实测中文结果通常在 150–500 字符。思考档位白名单含 rc.2 的 `xhigh`，模型不支持所选档位时按 `off → minimal → low → medium → high → xhigh → max → 模型首个档位` 回退。

**预测**复用主会话前缀，不写会话：

- `next` 的末尾预测指令要求按对话语言预测用户最可能发的下一条消息，每行一个候选，最多 20 词，不要编号、引号或解释。
- 预测完整复用主会话的 system、tools、toolHistory 与全部消息，然后把预测指令追加在末尾；默认沿用主会话模型和思考强度，最多 3 个候选；思考档位同样支持 `xhigh` 并按相同顺序回退。

## 限制

- 增强结果可在预览中复制或替换草稿；草稿含 `@` 引用 chip 或附件时替换按钮禁用并显示原因。预测采纳通过 `insertText` 追加后缀。
- 增强期间可以点预览里的「停止」中止请求；切会话、组件卸载、页面关闭和超时仍会自动中止请求。关闭流式预览（含按 Escape）同样会取消在途请求。
- 等待增强期间草稿被改动时不覆盖，这次模型调用白花。
- 输入预测现在是 profile 级开关，不再按浏览器本地生效；关掉后宿主不再为新回合触发预测，所有页面也不再显示建议。
- 草稿不是候选开头时收起建议；草稿里有 `@` 引用等非纯文本内容时不显示，避免副本与真实排版错位。
- 预测请求会读取完整会话前缀；长上下文下 cache read 成本仍随上下文长度增长。默认沿用主会话的高思考强度时，预测可能比原来的最低档更慢、更贵。
- 关掉「输入预测」后，回合结束不再触发预测。
- 增强按钮只在草稿非空时渲染；草稿清空后按钮隐藏，不给一个不能点的灰图标。
- 如果 Codex UI 或其他插件自带一份输入预测，仍可能出现第二个幽灵；本插件不探测、也不自动关闭别的插件，关掉其中一个即可。
- 增强的 system 模板基于上游原版演进，已重写核心原则与 few-shot 示例（强调只扩写不续写、口语转专业术语、按复杂度分点以及逐字符保留 `/`、`@` 路径及前后空格）。
- 极短输入（例如 `ui`）仍可能被增强模型扩写成英文；语言锁定只是模板里的指令。
- 增强的「800 字符左右」只是模板指令，代码不截断；真正的硬上限是 `enhance.maxOutputTokens`，命中时整次失败。
- 预测历史每个 session 只保留最近 20 回合；更早回合的结果不能再从 `/enhance-prompt/prediction` 读回。浏览器轮询达到 300 次上限后显示「预测请求错误」，不会永远停在「正在预测中……」；后台标签页不轮询。
- 预测命中 `max-tokens` 时保留到最后一个完整行，这是辅助建议可以接受的降级；增强命中时整次失败。

## 验证

```sh
cd plugins/dsh-enhance-prompt && pnpm check
```

`check` 先运行 `node build.mjs` 重新生成 `upstream/client.js`，再跑六组 `node:test`（当前 84 个测试通过）：

- `templates.test.mjs`：两份增强模板的 sha256 与字节数、占位符替换、trim/剥引号、合并配置的默认值与钳制、推理档位回退、错误分类、模型路线优先级。
- `host.test.mjs`：增强路由的匿名 401、非 owner 403 且业务回调未执行、owner 流式成功、会话模型回退、`max-tokens` 不写半截、provider 错误分类、超时、缺少模型、客户端断开中止、请求形状校验；测试替身按真实契约对同一 prepared call 的第二次 `stream()` 抛 `INVALID_PREPARED_CALL`，覆盖自动修复重新 `prepareCall`、前缀不变、`reset` 事件以及修复准备失败的错误事件。
- `predict.test.mjs`：只保留状态路由的断言、持久化状态接口的 owner 校验与请求校验、会话缺失与无模型路线、候选清理、完整前缀与末尾指令、预测档位（含 `xhigh`）与终止原因、回合结束单次触发、关闭开关、错误状态落盘、无 Web 服务的 headless 组合。
- `prediction-store.test.mjs`：按 `sessionId + turn` 的幂等写入、重新打开读取最新结果、过期 `pending` 恢复为错误、按 session 的最新索引、最近 20 回合保留与 KV 删除、旧记录键兼容、KV 后端选择与脏记录清理。
- `settings.test.mjs`：设置读写合并、`{ values, defaults, ranges, efforts }` 响应形状、数值/字段/模型校验、`xhigh` 放行、旧 `predict.nextEnabled` 迁移与保存清理、模型目录失败、非 owner、缺 configEditor、写入失败。
- `client.test.mjs`：三处座位注册（预测幽灵、增强按钮、配置卡）、增强四态、HoverCard 包装与回退、流式预览逐字追加与修复 `reset`、停止、复制、替换草稿与引用/附件禁用说明、草稿变更与错误处理、SSE 解析、配置表单由服务端元数据驱动与范围校验、设置快照发布、预测轮询上限/隐藏暂停、预测快照、快照合并、显示推导、副本复制的排版属性、错误文案。

本轮改动的单测与 `node tools/dsh-baseline.mjs --check --only plugins/dsh-enhance-prompt` 已通过；真实 Web 实例上的流式预览、停止、替换草稿、HoverCard 与配置卡新响应形状尚未在本次重新做页面级核对，发布前应在目标 Web profile 里做一次目视/交互冒烟。

## 上游

增强模板最初参考 CodeBuddy CN 1.122.1（扩展 `Tencent-Cloud.coding-copilot` 5.0.0），现已按第一性原理重构精简（去除了重复的语言复读、词表硬编码与冲突角色设定），两份模板当前校验值如下：

| 文件 | 字节 | sha256 |
| --- | --- | --- |
| `enhance-prompt-system.txt` | 4144 | `f6b4ccbc5e8a3556b64b2a4eb6d5e0d1de6d5d565d45b8df833066cb7ab58d12` |
| `enhance-prompt-user.txt` | 170 | `3d8919d12f48cf22660429abccae6d59e14d4d6001031d4580021431c0a2404c` |

输入预测部分取自 [`Stijnus/dsh-composer-predictions`](https://github.com/Stijnus/dsh-composer-predictions) npm 包 `dsh-composer-predictions@1.3.1`，MIT 许可，版权归上游贡献者。取用并改写的产物是宿主的预测引擎与浏览器幽灵逻辑，现在分别在 `upstream/predict.js` 和 `upstream/client.js` 里，接口从旧的 `/composer-prediction/*` 收敛为宿主触发、浏览器读取 `/enhance-prompt/prediction` 状态；旧的 `/enhance-prompt/predict` 与 `/enhance-prompt/predict/v2` 入口已删除。配置并入统一的 `predict` 段，设置 UI 重写为插件页配置卡，移除了 Codex UI 冲突探测、按浏览器本地开关和星级推广。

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
