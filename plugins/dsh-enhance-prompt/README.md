# @lynn123411/dsh-enhance-prompt

输入框里的两种模型辅助：回复结束后建议下一句、输入停顿后续写草稿，点模型选择器左侧的 ✨ 把当前草稿改写成更完整的提示词。两种功能共用一份插件配置。

## 概述

这个插件把原来的 `dsh-composer-predictions` 和 `dsh-enhance-prompt` 合成一个包，覆盖输入框里的两条辅助路径：

- **输入预测**：回合结束后在空输入框里给出下一句建议；输入停顿时续写光标处的草稿。两条路径和「快捷键立即请求」各有独立开关，可以只保留其中一种。Tab 采纳当前候选，Alt+↓ / Alt+↑ 换候选，Escape 关闭。只补全草稿，不发送消息。
- **增强提示词**：点输入框右下角、模型选择器左侧的 ✨，按 CodeBuddy 的两段模板把当前草稿改写成更完整的提示词，成功后直接替换；按钮变成「恢复原文」，再点一次回到增强前的草稿。

两种功能都只改草稿，不写会话历史，也不碰附件。模型调用走宿主 `ctx.llm`，浏览器不发 HTTP，也没有第二份凭据。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-enhance-prompt
```

这条命令把包写进 profile 的 `dependencies` 与 `dsh.profile.bundles`。包内 `cordis.patch.yml` 插入一条根层 Loader 行（`id: enhance-prompt`），同一条行同时装载宿主半边和浏览器半边。

插件没有单独的「总开关」：启用 bundle 就出现按钮和预测。输入预测在插件详情页的配置卡里有自己的开关；增强提示词靠按钮触发，没有额外开关。

配置卡在**插件 → 本插件详情页**的「输入辅助」一节，位于 README 之后。它是唯一配置入口，替代原 `dsh-composer-predictions` 的设置页和浏览器本地开关。

## 配置

配置卡分「输入预测」与「增强提示词」两节，保存后立即生效，不需要重启。输入预测的总开关在节标题右侧，下面三行分别是「下一句建议」「输入过程续写」「快捷键立即请求」；总开关关闭时三行置灰。超时、输出上限、候选数等放在每节的「高级限制」折叠区。

| 字段 | 默认 | 范围 | 说明 |
| --- | --- | --- | --- |
| `predict.enabled` | true | 布尔 | 输入预测总开关。关掉后不再请求，也不再显示幽灵，三个分项开关保留。 |
| `predict.nextEnabled` | true | 布尔 | 回合结束后的下一句建议。 |
| `predict.continueEnabled` | true | 布尔 | 输入停顿后的草稿续写，即「输入过程中的预测」。 |
| `predict.shortcutEnabled` | true | 布尔 | Ctrl+Alt+Enter（Mac ⌘⌥⏎）立即请求当前模式。 |
| `predict.provider` / `predict.model` | `""` / `""` | 字符串 | 预测模型。两个都空表示跟随当前会话；只填一个不会被接受。 |
| `predict.delaySeconds` | 1 | 1–60 | 草稿续写的输入停顿。下一句建议固定等回合结束后 600 ms。 |
| `predict.maxOutputTokens` | 220 | 16–4096 | 预测的输出上限。 |
| `predict.timeoutMs` | 20000 | 1000–120000 | 单次预测超时。 |
| `predict.maxMessages` | 10 | 2–40 | 拼进提示词的最近消息条数。 |
| `predict.maxChars` | 8000 | 500–40000 | 会话尾部与草稿的字符预算。 |
| `predict.maxSuggestions` | 3 | 1–5 | 一次返回的候选数。 |
| `predict.maxToolNotes` | 6 | 0–20 | 拼进提示词的近期工具调用条数。 |
| `predict.reasoningEffort` | `""` | 空 / `off` / `minimal` / `low` / `medium` / `high` / `max` | 空表示用模型支持的最低档；预测是辅助调用，默认不烧高思考。 |
| `enhance.provider` / `enhance.model` | `""` / `""` | 字符串 | 增强模型。两个都空表示跟随当前会话。 |
| `enhance.timeoutMs` | 20000 | 500–120000 | 单次增强超时。 |
| `enhance.maxOutputTokens` | 1000 | 64–4096 | 输出上限；命中时整次失败，不写半截。 |
| `enhance.minTextLength` | 1 | 1–10000 | 送模型前的最短字符数。按钮本身只按「全空」置灰。 |
| `enhance.reasoningEffort` | `"off"` | 空 / `off` / `minimal` / `low` / `medium` / `high` / `max` | 默认关闭思考；空表示跟随模型默认。 |

配置保存在 patch 行 `id: enhance-prompt` 的 `config` 里。除了配置卡，也可以直接改插件自己的 `cordis.patch.yml`，或在 profile 的 `cordis.patch.yml` 里用同一个 id 覆盖 `config`，然后重组 profile。

配置卡会校验数值范围、思考档位和模型路线：模型必须在宿主当前目录里，只填 provider 或 model 会被拒绝。数值不合法时字段标红，底部提示检查；保存失败保留草稿值，不覆盖上一次成功保存的配置。

## 实现

### 装配

一条根层 Loader 行同时装载两个半边：

- 宿主半边注册五条同源路由：`POST /enhance-prompt/v1`（增强，SSE）、`POST /enhance-prompt/predict`（预测，JSON）、`POST /enhance-prompt/predict/v2`（预测，SSE）、`GET/POST /enhance-prompt/settings`、`GET /enhance-prompt/models`。
- 浏览器半边注册 `conversation.input.overlay`（预测幽灵）、`conversation.input.right`（增强按钮，`order: -10`，在模型选择器之前）和 `plugins.bundle.config`（key 是包名，配置卡）。

宿主路由都要求 owner：`ctx.connection.admit(request)` 拒绝匿名与非 owner，被拒时不会走到模型调用。预测与增强共用同一份 `state.options`，配置保存时同步替换，后续请求立即用新值。

### 输入预测

宿主把会话尾部、近期工具调用和（续写模式下）光标前草稿拼成一次小请求：

- `next`：只在最近一条消息是助手回复时工作；给下一条用户消息建议。
- `continue`：只在草稿非空且光标在末尾时工作；请求续写。
- 模型输出按行清理：去编号/项目符号、引号、`user:` 前缀、`NONE`、重复项、提示词自身的标签和任务句，并把前端草稿已有的前缀剥掉。
- 相同请求共享一次调用并有上限 200 的结果缓存；每个调用方可以单独取消，全部离开时中止共享调用。
- 流式返回 `meta`、`delta`、`done` / `error` 事件。

浏览器半边量着原生编辑器的内边距、行高、光标位置和滚动位置画幽灵：`next` 横跨文本列，`continue` 贴着光标。输入、IME 组合、会话切换或回合开始都会中止在途预测并收起幽灵。Tab 只接受编辑器里的当前候选，不接管输入框控件上的焦点遍历。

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

- system 是 `templates/enhance-prompt-system.txt`，要求模型扮演提示词工程师，按固定原则改写，保持原语言，输出约 800 字符以内，只输出增强后的提示词。
- user 是 `templates/enhance-prompt-user.txt`，把用户原话填进 `{input}`，并用一段语言一致性指令压住翻译成英文的倾向。
- 默认 `reasoningEffort: "off"`，输出上限 1000 tokens；实测中文结果通常在 150–500 字符。

**预测**也是辅助调用，不带工具，不写会话：

- `next` 的 system 要求按对话语言预测用户最可能发的下一条消息，每行一个候选，最多 20 词，不要编号、引号或解释。
- `continue` 的 system 要求从草稿末尾续写，语言跟随对话与草稿，不重复已有文本，每行一个候选。
- 两者都用会话尾部与近期工具调用做上下文，默认输出 220 tokens，最多 3 个候选。

## 限制

- `setDraft` 是整体替换，增强后草稿里的文件/对话引用 chip 会消失。预测采纳走 `insertText`，不会清掉已有引用。
- 增强没有手动「停止」按钮；切会话、组件卸载、页面关闭和超时都会中止请求。
- 等待增强期间草稿被改动时不覆盖，这次模型调用白花。
- 输入预测现在是 profile 级开关，不再按浏览器本地生效；关掉后所有页面都不再请求。
- 预测只在输入框为空（下一句）或草稿非空且光标在末尾（续写）时工作；`/` 指令和 `@` 引用中间不请求。光标在草稿中间时没有续写锚点。
- 关掉「输入过程续写」后，输入停顿时不再请求；关掉「下一句建议」后，回合结束不再请求；关掉「快捷键立即请求」后，Ctrl+Alt+Enter / ⌘⌥⏎ 不拦截。总开关优先于三个分项。
- 如果 Codex UI 或其他插件自带一份输入预测，仍可能出现第二个幽灵；本插件不探测、也不自动关闭别的插件，关掉其中一个即可。
- 两份增强模板逐字节照抄，包括 system 模板里那条内部工单遗留的 few-shot（`'genie router'`、`Use canvas`）。它会给输出带一点「提到 canvas」的偏好；改模板会改变哈希和行为。
- 极短输入（例如 `ui`）仍可能被增强模型扩写成英文；语言锁定只是模板里的指令。
- 增强的「800 字符左右」只是模板指令，代码不截断；真正的硬上限是 `enhance.maxOutputTokens`，命中时整次失败。
- 预测命中 `max-tokens` 时保留到最后一个完整行，这是辅助建议可以接受的降级；增强命中时整次失败。

## 验证

```sh
cd plugins/dsh-enhance-prompt && pnpm check
```

`check` 跑五组 `node:test`：

- `templates.test.mjs`：两份增强模板的 sha256 与字节数、占位符替换、trim/剥引号、合并配置的默认值与钳制、推理档位回退、错误分类、模型路线优先级。
- `host.test.mjs`：增强路由的匿名 401、非 owner 403 且业务回调未执行、owner 流式成功、会话模型回退、`max-tokens` 不写半截、provider 错误分类、超时、缺少模型、客户端断开中止、请求形状校验。
- `predict.test.mjs`：预测 JSON/SSE 路由、结果缓存、会话缺失与无模型路线、续写流、候选清理、提示词拼装、预测档位与终止原因。
- `settings.test.mjs`：设置读写合并、数值/字段/模型校验、模型目录失败、非 owner、缺 configEditor、写入失败。
- `client.test.mjs`：三处座位注册（预测幽灵、增强按钮、配置卡）、增强四态、错误码映射、两套 SSE 解析、配置表单默认值与校验、设置快照发布、预测续写与候选流。

在已连接的 Web 页面做过真实验收：插件页的「输入辅助」配置卡能读到真实模型目录，把停顿从 1 改成 2 后保存成功，再改回 1；关掉「输入过程续写」并保存后，草稿停顿不再出现幽灵，重新打开后幽灵恢复；空会话里发一条 `hi`，回合结束后出现下一句幽灵，按 Tab 变成草稿；`我想优化一下ui` 约 2 秒返回中文提示词并替换，点「恢复原文」回到原文；旧 `dsh-composer-predictions` 卸载后，页面只剩新插件的一份幽灵。

## 上游

增强模板取自 CodeBuddy CN 1.122.1 的发布包（扩展 `Tencent-Cloud.coding-copilot` 5.0.0），逆向材料在 `/Users/tny/Desktop/work/rea/codebuddy-enhance-prompt`。两份文件逐字节保留，未做措辞修改：

| 文件 | 字节 | sha256 |
| --- | --- | --- |
| `enhance-prompt-system.txt` | 2986 | `14227948d6914a078e6ccc5efe811de260dbf0d44b1ad89ba0a67d8b44fd009a` |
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
