# @lynn123411/dsh-enhance-prompt

输入框里的两种模型辅助：回复结束后建议下一句；有草稿时，点模型选择器左侧的六芒星按钮把当前草稿改写成更完整的提示词。两种功能共用一份插件配置。

## 概述

这个插件把原来的 `dsh-composer-predictions` 和 `dsh-enhance-prompt` 合成一个包，覆盖输入框里的两条辅助路径：

- **输入预测**：回合结束后在空输入框里给出下一句建议，一个开关控制。Tab 采纳当前候选，Alt+↓ / Alt+↑ 换候选，Escape 关闭。只补全草稿，不发送消息。
- **增强提示词**：有草稿时，点输入框右下角、模型选择器左侧的六芒星按钮，按 CodeBuddy 的两段模板把当前草稿改写成更完整的提示词，成功后直接替换；按钮变成「恢复原文」，再点一次回到增强前的草稿。草稿为空时按钮不显示。

两种功能都只改草稿，不写会话历史，也不碰附件。模型调用走宿主 `ctx.llm`，浏览器只向同源宿主路由读取状态，没有第二份凭据。输入预测由宿主在回合结束时触发并持久化，浏览器刷新、关闭页面或无界面运行都不会打断宿主侧的预测。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-enhance-prompt
```

这条命令把包写进 profile 的 `dependencies` 与 `dsh.profile.bundles`。包内 `cordis.patch.yml` 插入一条根层 Loader 行（`id: enhance-prompt`），同一条行同时装载宿主半边和浏览器半边。

插件没有 bundle 级的总开关：启用 bundle 就出现按钮和预测。输入预测在插件详情页的配置卡里有一个开关；增强提示词靠按钮触发，没有额外开关。

配置卡在**插件 → 本插件详情页**的「输入辅助」一节，位于 README 之后。它是唯一配置入口，替代原 `dsh-composer-predictions` 的设置页和浏览器本地开关。

## 配置

配置卡分「输入预测」与「增强提示词」两节，保存后立即生效，不需要重启。输入预测的开关在节标题右侧；关掉后不再请求，也不再显示建议。超时、输出上限、候选数等放在每节的「高级限制」折叠区。

| 字段 | 默认 | 范围 | 说明 |
| --- | --- | --- | --- |
| `predict.enabled` | true | 布尔 | 输入预测开关。关掉后不再请求，也不再显示下一句建议。 |
| `predict.provider` / `predict.model` | `""` / `""` | 字符串 | 预测模型。两个都空表示跟随当前会话；只填一个不会被接受。 |
| `predict.maxOutputTokens` | 220 | 16–4096 | 自定义预测模型时的输出上限；跟随会话时沿用主会话请求的 `maxTokens`。 |
| `predict.timeoutMs` | 20000 | 1000–120000 | 单次预测超时。 |
| `predict.maxSuggestions` | 3 | 1–5 | 一次返回的候选数。 |
| `predict.reasoningEffort` | `""` | 空 / `off` / `minimal` / `low` / `medium` / `high` / `max` | 空表示跟随主会话的思考强度；指定值会覆盖。 |
| `enhance.provider` / `enhance.model` | `""` / `""` | 字符串 | 增强模型。两个都空表示跟随当前会话。 |
| `enhance.timeoutMs` | 20000 | 500–120000 | 单次增强超时。 |
| `enhance.maxOutputTokens` | 1000 | 64–4096 | 输出上限；命中时整次失败，不写半截。 |
| `enhance.minTextLength` | 1 | 1–10000 | 送模型前的最短字符数。按钮本身只按「全空」置灰。 |
| `enhance.reasoningEffort` | `"off"` | 空 / `off` / `minimal` / `low` / `medium` / `high` / `max` | 默认关闭思考；空表示跟随模型默认。 |

配置保存在 patch 行 `id: enhance-prompt` 的 `config` 里。除了配置卡，也可以直接改插件自己的 `cordis.patch.yml`，或在 profile 的 `cordis.patch.yml` 里用同一个 id 覆盖 `config`，然后重组 profile。

配置卡会校验数值范围、思考档位和模型路线：模型必须在宿主当前目录里，只填 provider 或 model 会被拒绝。数值不合法时字段标红，底部提示检查；保存失败保留草稿值，不覆盖上一次成功保存的配置。旧配置里的 `predict.nextEnabled: false` 按关闭处理，保存后只写 `predict.enabled`。

## 实现

### 装配

一条根层 Loader 行同时装载两个半边：

- 宿主半边注册六条同源路由：`POST /enhance-prompt/v1`（增强，SSE）、`POST /enhance-prompt/predict`（预测，JSON）、`POST /enhance-prompt/predict/v2`（预测，SSE）、`POST /enhance-prompt/prediction`（持久化预测状态）、`GET/POST /enhance-prompt/settings`、`GET /enhance-prompt/models`。
- 浏览器半边注册 `conversation.input.overlay`（下一句建议的幽灵）、`conversation.input.right`（增强按钮，`order: -10`，在模型选择器之前）和 `plugins.bundle.config`（key 是包名，配置卡）。

宿主路由都要求 owner：`ctx.connection.admit(request)` 拒绝匿名与非 owner，被拒时不会走到模型调用。预测与增强共用同一份 `state.options`，配置保存时同步替换，后续请求立即用新值。

没有 `webServer` 的组合（例如 `headless` profile）会跳过全部 HTTP 路由，只保留宿主侧的回合事件监听、预测调用和持久化；因此无头模式不需要浏览器，也不会因为缺少路由服务而启动失败。

### 输入预测

宿主复用主会话的完整请求前缀，并在 history 末尾追加一条 user 预测指令：

- `next`：只在最近一条消息是助手回复时工作；给下一条用户消息建议。
- 前缀由 `session.deriveMessages()`、`session.requestHeader()?.tools` 与 `session.toolHistory()` 组成；不改写 system 消息，也不把预测指令放进 `system` 参数。
- 默认沿用主会话的模型、思考强度与 `maxTokens`；只有显式配置 `predict.provider` / `predict.model` 时才切换到自定义路由。
- 预测中输入框显示「正在预测中……」；有预测结果时，输入框为空就整句以灰色显示，输入与候选开头一致时只把未输入的后缀以灰色接在后面。草稿非空时要求光标确认在草稿末尾；光标还没落进输入框时按未聚焦处理，所以点进输入框不会让提示闪一下。
- 宿主监听 `session/event` 的 `turn/end`，为每个完成的回合在持久化 KV 存储里先写一条 `pending` 记录，再调用模型；结果按 `sessionId + turn` 落盘为 `ready`、`none` 或 `error`。同一回合的 `turn/end` 重复到达时，第二次会被已有记录挡住，因此最多只触发一次预测。
- 旧的 `/enhance-prompt/predict` 与 `/enhance-prompt/predict/v2` 入口也会先查当前回合的持久化记录；已有记录直接复用，不会再次调用模型。
- 预测过程中关闭浏览器或整个 Web 界面都不影响宿主任务；重新打开页面时会从 `/enhance-prompt/prediction` 读回持久化结果。无头运行同样走宿主事件触发，不需要浏览器参与。
- 预测请求失败时持久化为 `error` 状态，输入框以灰色显示「预测请求错误」。
- 模型输出按行清理：去编号/项目符号、引号、`user:` 前缀、`NONE`、重复项、提示词自身的标签和任务句。
- 相同请求共享一次调用并有上限 200 的结果缓存；每个调用方可以单独取消，全部离开时中止共享调用。
- 流式返回 `delta`、`done` / `error` 事件。

浏览器半边把宿主持久化的快照当作唯一事实来源，只读不改：显示什么完全由「快照 + 草稿 + 光标是否在末尾 + 是否按过 Escape」推导出来。光标有三种状态：在末尾、不在末尾、未知（选区还没落进输入框）；只有「不在末尾」和「未知」会让非空草稿收起建议。Tab 采纳只把后缀写进草稿，不改任何状态，所以采纳后删掉一个字符或清空草稿，同一条建议会立刻回来。Escape 记下「这一回合、这份草稿」不再显示，草稿一变就恢复。Alt+↓ / Alt+↑ 只改当前候选序号，换回合时归零。

灰色文字不靠量光标来定位：插件在输入框上叠一层与它同盒、同排版的副本，副本里先放一遍不可见的草稿，再接灰色后缀、候选序号和 Tab 键帽，由浏览器自己排版。结果是灰色文字与草稿落在同一条基线上，够长时像真实文字一样折行，输入框滚动时跟着走并裁在可见区域内。副本只复制决定字形位置的排版属性，不改宿主的编辑器节点；输入框里出现 `@` 引用等带盒子的内容时不显示副本。

它只读取宿主持久化状态；`pending` 状态每 500ms 重新读取一次，页面刷新会恢复同一回合已有的建议，绝不会因此再次触发预测。输入、会话切换或回合开始只收起幽灵，不会中止宿主的预测任务。Tab 只接受编辑器里的当前候选，不接管输入框控件上的焦点遍历。

### 增强提示词

宿主校验请求、长度和模型路线后，用 `ctx.llm.prepareCall` 发一次普通 chat 请求：

```
messages: [{ role: "user", content: [{ type: "text", text: userTemplate.replace("{input}", draft) }] }]
system:   systemTemplate
```

流里只转发 `text-delta`，最后发 `done { text }`；模型失败、超时、取消、截断都发 `error { code }`。最终文本 trim 后剥掉首尾各一个引号字符，不剥 Markdown 围栏，也不猜前缀。

客户端收到完整结果才调用一次 `inputActions.setDraft(final)`，不在流式过程中反复写草稿。异步返回先核对会话、输入阶段和草稿内容：等待期间用户改了草稿或切换了会话，就不覆盖，提示「草稿已改动，未替换增强结果」。同一会话的并发增强只保留最后一次，新的会中止旧的。

### 配置卡

配置卡是插件页面里的一个 React 组件，自己读 `/enhance-prompt/settings` 与 `/enhance-prompt/models`，保存时把两节完整值 POST 回去。它不在浏览器本地存一份开关：所有页面、所有标签页读的是 profile 里的同一份配置。保存成功后通过页面内订阅和 `localStorage` 变更戳让输入框里的预测立即换用新值。

## 模型体验

**增强**只发一次请求，不带会话历史、附件、工具或项目上下文，和 CodeBuddy 一致：

- system 是 `templates/enhance-prompt-system.txt`，要求模型扮演提示词工程师，按复杂度自动选择排版（多状态/多条件使用总括句 + 紧凑编号列表 + 底部前提约束，单一目标保持简洁段落），保持原语言、保留 `/` 命令与 `@` 引用及其紧邻空格，输出约 800 字符以内，只输出增强后的提示词。
- user 是 `templates/enhance-prompt-user.txt`，把用户原话填进 `{input}`，并用一段语言一致性指令压住翻译成英文的倾向。
- 默认 `reasoningEffort: "off"`，输出上限 1000 tokens；实测中文结果通常在 150–500 字符。

**预测**复用主会话前缀，不写会话：

- `next` 的末尾预测指令要求按对话语言预测用户最可能发的下一条消息，每行一个候选，最多 20 词，不要编号、引号或解释。
- 预测完整复用主会话的 system、tools、toolHistory 与全部消息，然后把预测指令追加在末尾；默认沿用主会话模型和思考强度，最多 3 个候选。

## 限制

- `setDraft` 是整体替换，增强后草稿里的文件/对话引用 chip 会消失。预测采纳走 `insertText`。
- 增强没有手动「停止」按钮；切会话、组件卸载、页面关闭和超时都会中止请求。
- 等待增强期间草稿被改动时不覆盖，这次模型调用白花。
- 输入预测现在是 profile 级开关，不再按浏览器本地生效；关掉后宿主不再为新回合触发预测，所有页面也不再显示建议。
- 草稿不是候选开头时收起建议；草稿里有 `@` 引用等非纯文本内容时不显示，避免副本与真实排版错位。
- 预测请求会读取完整会话前缀；长上下文下 cache read 成本仍随上下文长度增长。默认沿用主会话的高思考强度时，预测可能比原来的最低档更慢、更贵。
- 关掉「输入预测」后，回合结束不再触发预测。
- 增强按钮只在草稿非空时渲染；草稿清空后按钮隐藏，不给一个不能点的灰图标。
- 如果 Codex UI 或其他插件自带一份输入预测，仍可能出现第二个幽灵；本插件不探测、也不自动关闭别的插件，关掉其中一个即可。
- 增强的 system 模板基于上游原版演进，已重写结构化排版规则与 few-shot 示例（移除了上游遗留的 `Next.js` 与 `genie router` / `Use canvas` 样例），补充了按复杂度分点与保留 `/`、`@` 符号及前后空格的约束。
- 极短输入（例如 `ui`）仍可能被增强模型扩写成英文；语言锁定只是模板里的指令。
- 增强的「800 字符左右」只是模板指令，代码不截断；真正的硬上限是 `enhance.maxOutputTokens`，命中时整次失败。
- 预测命中 `max-tokens` 时保留到最后一个完整行，这是辅助建议可以接受的降级；增强命中时整次失败。

## 验证

```sh
cd plugins/dsh-enhance-prompt && pnpm check
```

`check` 跑六组 `node:test`：

- `templates.test.mjs`：两份增强模板的 sha256 与字节数、占位符替换、trim/剥引号、合并配置的默认值与钳制、推理档位回退、错误分类、模型路线优先级。
- `host.test.mjs`：增强路由的匿名 401、非 owner 403 且业务回调未执行、owner 流式成功、会话模型回退、`max-tokens` 不写半截、provider 错误分类、超时、缺少模型、客户端断开中止、请求形状校验。
- `predict.test.mjs`：预测 JSON/SSE 路由、结果缓存、会话缺失与无模型路线、候选清理、完整前缀与末尾指令、预测档位与终止原因、回合结束单次触发、错误状态落盘、无 Web 服务的 headless 组合。
- `prediction-store.test.mjs`：按 `sessionId + turn` 的幂等写入、重新打开读取最新结果、过期 `pending` 恢复为错误、KV 后端选择与脏记录清理。
- `settings.test.mjs`：设置读写合并、数值/字段/模型校验、模型目录失败、非 owner、缺 configEditor、写入失败。
- `client.test.mjs`：三处座位注册（预测幽灵、增强按钮、配置卡）、增强四态、错误码映射、两套 SSE 解析、配置表单默认值与校验、设置快照发布、预测候选清理与流、预测快照、快照合并、显示推导、副本复制的排版属性、错误文案。

在已连接的 Web 页面核对过：配置卡能读到真实模型目录，只剩「输入预测」一个开关，字段下面没有说明小字；插件详情页显示本仓库生成的配图；输入框为空时不显示增强按钮，有草稿时出现六芒星。输入预测在真实回合结束后会落盘，刷新页面会从持久化记录恢复同一条建议且不重新触发模型；关闭浏览器后重新打开仍能看到该回合结果；错误状态显示灰色「预测请求错误」。headless 组合也实际运行过：`dsh --profile headless --patch ...` 能在退出前完成预测并落盘。

## 上游

增强模板取自 CodeBuddy CN 1.122.1 的发布包（扩展 `Tencent-Cloud.coding-copilot` 5.0.0），逆向材料在 `/Users/tny/Desktop/work/rea/codebuddy-enhance-prompt`。`enhance-prompt-user.txt` 逐字节保留，`enhance-prompt-system.txt` 在此基础上优化了结构化排版与示例，并补充了保留 `/` 命令与 `@` 引用及其前后空格的约束：

| 文件 | 字节 | sha256 |
| --- | --- | --- |
| `enhance-prompt-system.txt` | 5076 | `2a0509c2f9a859de1a253e41efa434e34f55310404d1acb1ef11f363596a7532` |
| `enhance-prompt-user.txt` | 1248 | `d8da3f95bf16d470d3423d15c681047b5a409e2f28e9e94693422356060fd632` |

输入预测部分取自 [`Stijnus/dsh-composer-predictions`](https://github.com/Stijnus/dsh-composer-predictions) npm 包 `dsh-composer-predictions@1.3.1`，MIT 许可，版权归上游贡献者。取用并改写的产物是宿主的预测引擎与浏览器幽灵逻辑，现在分别在 `upstream/predict.js` 和 `upstream/client.js` 里，接口从旧的 `/composer-prediction/*` 改为 `/enhance-prompt/predict*`，配置并入统一的 `predict` 段，设置 UI 重写为插件页配置卡，移除了 Codex UI 冲突探测、按浏览器本地开关和星级推广。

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
