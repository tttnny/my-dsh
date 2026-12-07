# @lynn123411/dsh-composer-predictions

输入框的 Tab 自动补全：回复结束后建议下一句，输入停顿后续写草稿，Alt+↓ 切换候选。

## 概述

插件在输入框上方叠一层灰色幽灵文字，按一次 Tab 就把候选放进草稿，不发送。

- **下一句**：助手这一轮结束、输入框还空着时，猜你接下来最可能发的那句话。
- **草稿续写**：输入框里有文字、光标停在末尾并停顿时，接着你的话往下写，语言跟着对话走。
- **多个候选**：一次最多给三条，Alt+↓ / Alt+↑ 轮换，Esc 收起当前候选，打字就丢掉整层提示。
- **手动要一次**：Ctrl+Alt+Enter，Mac 上 ⌘⌥⏎，不等停顿立刻要一次补全。
- **点得进去**：提示只是画在草稿上，点它会把光标放进输入框，不会吞掉点击。

预测会消耗模型用量。开关只影响当前浏览器，模型和停顿时间保存进 profile 里这个插件那一行。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-composer-predictions
```

这条命令把包名写进 profile 的 `dependencies`，并登记进 `dsh.profile.bundles`。包内 `cordis.patch.yml` 随之插入一条根层行，同时承载宿主半边和浏览器半边：

```yaml
- insert:
    - id: composer-predictions
      name: "@lynn123411/dsh-composer-predictions"
```

开关在**设置 → 输入预测**，对当前浏览器生效，存在 `localStorage` 的 `dsh-composer-predictions.enabled`，默认开启。同页的「预测模型」和「停顿时间」改的是 profile 里那一行的 `config`，保存后立刻生效，不需要重载插件。整条 loader entry 关掉时插件完全不加载，输入框里也不再有提示。

## 配置

`cordis.patch.yml` 里那一行的 `config` 就是全部配置：

| 键 | 默认值 | 含义 |
| --- | --- | --- |
| `delaySeconds` | `1` | 草稿续写前的停顿秒数，取值 1–60 |
| `maxOutputTokens` | `220` | 一次预测的输出上限，16–4096 |
| `timeoutMs` | `20000` | 一次预测的超时，1000–120000 |
| `maxMessages` | `10` | 带给模型的对话尾部条数，2–40 |
| `maxChars` | `8000` | 对话尾部的字符上限，500–40000 |
| `maxSuggestions` | `3` | 一次最多给几个候选，1–5 |
| `maxToolNotes` | `6` | 带上的最近工具调用条数，0–20 |
| `provider` / `model` | 空 | 固定预测路线，两个一起写才生效 |
| `reasoningEffort` | 空 | 固定路线使用的推理等级，`off` / `low` / `high` / `max` |

不写 `provider` 和 `model` 时，预测沿用这个会话自己的路线；写了就照写死的路线发，两个只写一个等于没写。「设置 → 输入预测」页的模型菜单列的是 DSH 当前的模型目录，选中「跟随会话」就回到会话路线。

## 实现

宿主半边注册四个同源路由：`POST /composer-prediction`（一次拿完整候选）、`POST /composer-prediction/v2`（SSE 逐字给）、`GET /composer-prediction/settings`、`GET /composer-prediction/models`。四个都先过 `ctx.connection.admit(request)`，只放行 owner：预测要读 owner 的会话，也要花 owner 的模型额度。同一请求还在跑时共用一次模型调用，`POST /composer-prediction/v2` 的多个读者共用同一份增量。

浏览器半边用 `conversation.input.overlay` 座位把幽灵画在输入框卡片上，量着原生编辑器的内边距、行高和滚动位置画，因此在**设置 → 输入预测**里注册了自己的一节。宿主半边的 `inject` 声明了 `connection`、`connection.authentication`、`llm`、`sessions`、`webServer`；`connection.authentication` 不能少，Cordis 追踪读取时要求调用 `admit()` 的一方声明这个嵌套服务，漏了就每次请求都抛 `cannot get property "connection.authentication" without inject`，设置页和预测一起失效。包内 `index.js` 只做这一层声明，其余实现原样放在 `upstream/`。

## 模型体验

预测是一次小的辅助模型调用：把对话尾部和最近的工具调用整理成提示词，让模型按「用户接下来会打什么」输出最多三行纯文本。续写模式的提示词要求接着草稿、不重复已有文字、不换语言；模型认为没有合适的后续时回 `NONE`，插件就不显示任何候选。默认取会话路线的**最低推理等级**，这一路的花费明显小于主对话。

## 限制

- 只建议，不发送；Tab 只把候选变成草稿，发不发还是你自己决定。
- 只对 owner 生效。非 owner 的请求一律 403，被拒的凭据保持原有的 401。
- 开关按浏览器存，换浏览器或清掉站点数据后回到默认开启；模型与停顿时间才是 profile 级的。
- 宿主里同时装了自带预测的 Codex UI 时，两个幽灵会抢同一个座位，Tab 可能采纳另一个。设置页检测到这种情况会提示对应的插件覆盖方法。
- 预测失败、超时或没有候选时不报错，只是不显示提示。

## 验证

```sh
cd plugins/dsh-composer-predictions && pnpm check
```

`node --test` 覆盖两件事：`inject` 必须带上 `connection.authentication`（漏了就是设置页那句「无法加载输入预测设置。」的成因）；设置页与模型目录两个路由在 owner、非 owner、被拒凭据三种准入结果下各自的状态码和响应体，另有一条用例守住浏览器半边的模块 id 与包名一致。

手工验收：装好后重启 Harness，打开**设置 → 输入预测**应看到模型菜单、停顿时间和开关，而不是「无法加载输入预测设置。」；回到对话发一条消息，等助手答完，空输入框上方应出现灰色下一句，按 Tab 变成草稿，Alt+↓ 换候选；在输入框里打半句停住一秒，应出现续写。

## 上游

取自 [`Stijnus/dsh-composer-predictions`](https://github.com/Stijnus/dsh-composer-predictions) 的 npm 包 `dsh-composer-predictions@1.3.1`，MIT 许可，版权归上游作者。取用的产物原样放在 `upstream/`：`index.js`（宿主半边）、`client.js`（浏览器半边）、`locale/en.json`、`locale/zh.json`；图标 `assets/icon.svg` 来自同一个包。

本地改动只有四处：`index.js` 用一层再导出补上 `connection.authentication` 声明；`upstream/client.js` 的 `__ModuleLoader__.load` id 由 `dsh-composer-predictions` 改为 `@lynn123411/dsh-composer-predictions`；`cordis.patch.yml` 的行名与包名对齐；补了包内 README 与 `test/host.test.mjs`。上游代码本身没有改动，同步时整目录替换 `upstream/` 再补上这四处即可。
