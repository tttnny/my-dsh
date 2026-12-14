# @lynn123411/dsh-native-plus

对话界面增强：会话头部布局与 Markdown 正文装饰。

## 概述

插件分两块。

**会话头部**在会话区域够宽时使用单行，将视图移到右侧，并把「更多操作」放在标题和模式标签旁。窄会话区域沿用宿主双行布局，溢出视图可在「更多会话视图」中打开。

**Markdown 增强**沿用 DSH 的配色整理正文：标题 h1–h6 与列表标记在浅色下用链接蓝与主文字的混色（对比度达到 4.5:1），深色下沿用宿主链接蓝，字号、字重、间距和符号形态保持宿主原样；引用、表头与行内代码用固定浅灰 `#F4F4F4`；引用、表格、代码块与两张文件卡片共用 16px 圆角与 elevation 描边；正文里的图片换成 elevation 的发丝描边与两层柔光，圆角沿用宿主的 12px。分隔线两端淡出。Windows 高对比（`forced-colors: active`）下，只靠阴影的描边会换成 1px 的 `CanvasText` 实线边框。

颜色几乎全部来自宿主的令牌，深浅两套主题自动跟随。唯一由插件自有的颜色是面板底色 `#F4F4F4`，深色下换成宿主的中性色 850。行高、段落间距、列表缩进、标题的字号与上下间距全部沿用宿主，插件不为它们提供可调项。行内代码默认把底色换成面板色，描边与柔光默认关闭。

两块各自可以单独关闭；「Markdown 增强」还有一处总开关，关掉后整组装饰同时停用，组内各子项的选择原样保留、只是置灰。每一组装饰也能单独开关，行内代码的开关打开后再展开「加深灰色」与「描边样式」两个子项。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-native-plus
```

这条命令把包名写进 profile 的 `dependencies` 与 `dsh.profile.bundles`，包内 `cordis.patch.yml` 随之插入一条 root loader entry（`id: dsh-native-plus`）。

在插件页或 `plugin_manager` 停用这条 loader entry 时，插件移除自己插入的样式表和写在 `<html>` 上的属性。重新启用时重新注入。行 id 同时是配置命名空间，宿主 `Config` 与浏览器 `ctx.configForms.get('dsh-native-plus')` 读写的是同一份值。

## 配置

### 思考过程机器翻译

在「插件 → 对话界面增强 → 思考过程翻译」可以切换「第三方 API 翻译」，默认开启。关闭时恢复官方翻译的设置和服务。第三方的供应商、地址和模型配置会保留，重新开启后继续使用。

启用 DSH 官方「思考过程机器翻译」插件。在「对话界面增强」的第三方翻译区域填写 API 基础地址、模型 ID 和可选的 API Key后保存。

点击「测试连通性」会用已保存的配置翻译固定短句 `Hello`，可能产生费用。测试不发送会话内容，也不切换当前服务。失败时按安全摘要区分失败阶段：HTTP 状态码、超时、网络错误、响应超长、JSON 解析失败、空译文或被长度上限截断；提示里不会出现 API 密钥或响应正文。

官方翻译组件不可用时，配置卡给出静态说明；宿主提供可选服务 `pluginNavigation` 时同时显示「打开官方翻译插件页」按钮，直接打开官方思考过程翻译组合包的插件页；服务缺失时不渲染该按钮。

在官方插件详情页的「翻译服务」下拉框选择 **OpenAI Chat**，使用官方控件设置目标语言并保存。关闭官方翻译组件或套件会停止兼容翻译。

API Key 按服务地址保存在 DSH 凭据库中。保存后输入框清空，留空会保留原密钥。输入新密钥可替换原密钥，点击「移除密钥」后再保存即可删除。切换地址时请重新确认该地址的密钥。

界面保存的密钥优先。当前地址没有已保存的密钥时，仍可沿用 DSH 宿主的环境变量。环境变量中的密钥只用于与其配套的 API 基础地址。

| 环境变量 | 用途 |
| --- | --- |
| `NATIVE_PLUS_TRANSLATION_OPENAI_BASE_URL` | API 基础地址，例如 `https://api.example.com/v1`。宿主会追加 `/chat/completions`。 |
| `NATIVE_PLUS_TRANSLATION_OPENAI_MODEL` | 第三方服务提供的模型 ID。 |
| `NATIVE_PLUS_TRANSLATION_OPENAI_API_KEY` | 服务需要认证时填写。宿主通过 Bearer 请求头发送。 |

选择 OpenAI Chat 后，官方翻译入口会把待翻译的思考片段发到配置的地址。翻译结果按服务地址和模型分别缓存。兼容层基于 DSH `0.3.0-rc.2` 的官方组件构建；两个官方翻译包在 `devDependencies` 中精确锁定 `0.3.0-rc.2`，构建前还会核对它们的版本与补丁源文件的 SHA-256 清单，见「实现」。

### 界面增强

配置界面在宿主「插件」页本插件的详情页上，按「思考过程翻译」「会话头部」「Markdown 增强」「预览」四组排列。排版沿用宿主设置页的语言：13px 的分组标题下挂一张 20px 圆角的描边卡片，行距 16px、行间 1px 分隔线，14px 的行标题配 12px 灰色说明，开关在行尾右对齐。整块表单最宽 680px，窗口更窄时按容器收缩。

「Markdown 增强」的总开关放在分组标题行的右端，与卡片里的开关上下对齐。Markdown 预览随开关即时变化，对话正文使用宿主已确认的配置。保存失败时，出错的那一组卡片末尾出现一行错误说明和「重试」，其余分组照常可用。

配置只读（例如被更高层配置覆盖或没有写权限）时，卡片顶部用 `role=status` 说明「当前配置只读，可能由更高层配置覆盖」，开关与恢复按钮同时禁用。预览卡片底部的「恢复默认设置」按钮按默认配置写回差异字段：不可写或保存中禁用，保存失败沿用逐组错误提示与重试。

界面上的 14 个字段写在 [src/client/schema.ts](./src/client/schema.ts) 里，宿主 schema 与配置卡片共用这些定义。分组标题、卡片和行由卡片组件按字段表渲染，子项缩进挂在父项下面。

| 字段 | 范围 | 默认 | 说明 |
| --- | --- | --- | --- |
| 头部布局 | 开 / 关 | 开 | 会话区域够宽时使用单行头部，视图靠右，更多操作位于标题旁。 |
| Markdown 增强 | 开 / 关 | 开 | Markdown 增强的总开关。关掉后这一组装饰全部停用，组内各开关置灰但保留各自的选择。 |
| 标题与列表 | 开 / 关 | 关 | 标题 h1–h6 与列表标记在浅色下换成链接蓝与主文字的混色，深色沿用宿主链接蓝。 |
| 引用卡片 | 开 / 关 | 开 | 引用的底色、蓝竖线、圆角与卡片外框。 |
| 表格卡片 | 开 / 关 | 开 | 表格的卡片外框、表头底色与单元格边距。 |
| 代码块 | 开 / 关 | 开 | 代码块外框、标题条与行号颜色。 |
| 分隔线 | 开 / 关 | 开 | 分隔线的渐变与间距。 |
| 图片 | 开 / 关 | 开 | 助手正文里 Markdown 图片的描边与柔光，圆角沿用宿主的 12px。 |
| 文件改动卡片 | 开 / 关 | 开 | 对话末尾「已编辑 N 个文件」那张卡片的外框描边。 |
| presented 文件卡片 | 开 / 关 | 开 | presented 文件卡片的外框描边。 |
| 行内代码 | 开 / 关 | 开 | 行内代码的总开关，打开后展开下面两项。 |
| 加深灰色 | 开 / 关 | 开 | 把行内代码的底色换成面板色。 |
| 描边样式 | 开 / 关 | 关 | 行内代码的卡片描边与柔光。 |
| 第三方 API 翻译 | 开 / 关 | 开 | 为官方思考过程翻译添加 OpenAI Chat 选项。 |

两组设置各自独立；「头部布局」默认开启，Markdown 各项默认开启，「标题与列表」与「描边样式」默认关闭。总开关只影响生效，不改写子项：关掉时子项的值原样留在配置里，重新打开就照这些值恢复。「加深灰色」「描边样式」只在行内代码的父项打开时生效。旧配置缺少开关时沿用默认值；已删除的旧键不再读取，由配置层忽略。

投影写一组根属性：

| 名字 | 作用 |
| --- | --- |
| `data-native-plus` | 插件生效标记 |
| `data-np-header-tabs` | 会话头部：标签靠右上 |
| `data-np-heading-list` | 标题与列表标记 |
| `data-np-quotes` | 引用卡片 |
| `data-np-tables` | 表格卡片 |
| `data-np-code` | 代码块 |
| `data-np-rules` | 分隔线 |
| `data-np-images` | 图片的描边与柔光 |
| `data-np-changed-files` | 文件改动卡片 |
| `data-np-presented-files` | presented 文件卡片 |
| `data-np-inline-tint` | 行内代码：加深灰色（父子都打开时才有） |
| `data-np-inline-stroke` | 行内代码：描边样式（父子都打开时才有） |

Markdown 总开关不占属性：它关掉后，表里属于 Markdown 分组的属性一起撤掉，头部那一条留在原处。

字段都标了 `.volatile()`。界面增强配置即时更新 `<html>` 上的属性，第三方翻译配置即时切换对应的宿主服务。宿主提供配置服务时，插件详情页会显示配置卡片。

工作区运行标记现由[左侧边栏增强](../dsh-sidebar-plus/README.md)提供。本插件配置不再声明旧的 `workspaceActivity` 字段；早期写在本插件配置里的该值会被宿主原样保留但不再读取，请到左侧边栏增强的配置里设置这一偏好（默认开启）。

## 实现

### 装配

这一行同时承载两个半边：

- **宿主半边**（`lib/index.js`）：由字段表生成 `Config` 的形状，并登记 `settings.configure({ auto: false })`——配置界面在「插件」页上，不让内核按 schema 再生成一份同字段的设置页。
- **浏览器半边**（`lib/client.js`）注入四张样式表（tokens / markdown / header / card），把配置投影到 `<html>`，并在「插件」页挂配置卡片。翻译面板实例由每次插件 `apply` 自己创建的 observable 注入（`hooks.translationPanel`）；官方翻译组件挂载时生成面板，`NativePlusCard` 订阅后以 `panel` prop 传给 `TranslationPanel`，关闭第三方翻译或卸载时清空并释放。不再存在模块级单例 `active` / 监听器。配置卡通过 `ctx.get('pluginNavigation')` 可选读取宿主导航服务（不加入顶层 `inject`），把 `openBundle('@deepseek-ai/dsh-experimental-cot-translation-bundle')` 作为 `openOfficial` 注入。

宿主半边使用 `settings`。浏览器半边使用 `configForms` 读配置，通过 `slots` 与 `locale` 挂载配置卡片及翻译。`package.json` 的 `dsh.client.inject` 声明客户端依赖的插件契约包。

`cordis.patch.yml` 还插入 `native-plus-translator` 与 `native-plus-cot-translation` 两条宿主组件，承载翻译服务与翻译控制器。两个组件通过包的 `translator` 和 `cot-translation` 子路径加载，插件页通过对应子路径的语言资源显示「翻译服务增强」和「思考过程翻译增强」。客户端半边由包根提供。

样式表用 `data-plugin` 与 `data-plugin-css` 标记来源，卸载时按本次挂载插入的实际节点移除。

### 会话头部

头部样式只改宿主的排版，不移动 DOM，也不改宿主的事件。选择器全部落在宿主已经发布的语义属性上：

- `[data-phase]` 与 `conversation.header` 槽位共同定位带视图标签的会话区域，用于测量实际列宽。
- `[data-context-menu-trigger]`：标题旁的「更多操作」。
- `[data-conversation-header-corner]`：头部最右的角落座位。

实现方式是把标题行和工具簇用 `display: contents` 拍平到头部，再按 `order` 排成一行：标题簇 → 更多操作 → 标签条（占满剩余宽度、内容靠右）→ 工具按钮 → 角落座位。头部由两行收成一行，高度从宿主的 76px 收到约 50px；标签的字号、选中色、溢出折叠仍由宿主决定。

拍平会连宿主放在标题行上的窗口让位一起丢掉，所以头部行自己按 `--dsh-frame-leading-clearance` 补起始内边距，且不低于宿主原来的 20px。macOS 侧边栏收起时宿主发布这个变量，标题因此让开红绿灯和「展开侧边栏 / 新会话」两个按钮；侧边栏展开时变量不发布，头部保持 20px。

会话区域达到 520px 且有多个视图时才启用单行布局。会话区域的宽度随两侧栏变化。低于 520px 时，宿主的标题行断点、标签行测宽和溢出菜单照常工作。

### 正文装饰的作用范围

正文层只作用于助手回答的正文（`[data-chat-flow-kind='assistant-step']`）：推理块用同一个 flow kind，但它带 `data-chat-group-part='reasoning'`，被排除在外——推理行要保持宿主的小字号与紧凑行距；工具行的 flow kind 是 `tool-call`，宿主本来就不在里面放 markdown 元素。

行高、段落间距、列表缩进与标题的字号、上下间距全部沿用宿主；插件只给标题与列表标记换色。行内代码把底色换成面板色；打开「描边样式」后，才把边框换成宿主 elevation 的发丝色并加两层极淡柔光。字体与字号始终是宿主的。

图片按元素名命中正文里的 `<img>`：宿主把 Markdown 图片包在预览按钮里，图片本身是 12px 圆角、没有描边，插件只补一层 `--dsw-elevation-panel`，不挪位置、不改尺寸，也不碰用户消息里的附件缩略图。

文件改动卡片与 presented 文件卡片不在正文层里，分别挂在宿主的 `data-changed-files` 与 `data-presented-file` 根上，只换外框：宿主的 0.5px 边框让位给 `--dsw-elevation-panel` 的描边与两层柔光，圆角、底色、内部排版都不动。

装饰通过元素名和宿主的语义属性定位，包括 `data-chat-flow-kind`、`data-chat-group-part`、`data-code-block-banner`、`data-line-numbers` 和 `data-presented-file`。

### 颜色从哪里来

除了面板底色，插件不拥有颜色：它只给宿主的令牌起名字，然后再用一次。

| 用途 | 取值 |
| --- | --- |
| 标题 h1–h6、列表标记（浅色） | `--dsw-alias-link` 85% 与 `--dsw-alias-label-primary` 15% 的 `color-mix(in srgb, …)` |
| 标题 h1–h6、列表标记（深色） | `--dsw-alias-link` |
| 引用底、表头底、行内代码底 | 插件固定 `#F4F4F4`（深色下 `--dsw-static-neutral-850`） |
| 引用竖线、分隔线 | `--dsw-alias-link`，分隔线再按明度混出 |
| 代码块标题条分隔线 | 由 `--dsw-alias-link` 混出的发丝线 |
| 行内代码描边 | `--dsw-elevation-stroke-color` |
| 行内代码柔光 | 宿主黑色，浅色混 14% / 8%、深色 60% / 40% |
| 代码块底与标题条 | `--dsw-alias-markdown-code-block` / `-banner` |
| 语法高亮 | 宿主的 `--shiki-token-*`，插件一个字都不写 |

标题与列表标记在浅色下用宿主链接蓝与主文字按 85% / 15% 混色，对白纸的对比度约 5.34:1；深色下保留宿主链接蓝，约 7.83:1。`test-tokens.mjs` 对浅色与深色都按 4.5:1 的下限核对，并额外验证宿主原生链接蓝在浅色下低于 4.5:1、混色后确实高于下限。

面板底色是插件唯一自有的颜色：宿主没有正好等于 `#F4F4F4` 的中性令牌，最近的是 `--dsw-static-neutral-100`（`#F5F5F5`）。深色下换成宿主的中性 850，避免固定浅灰在暗色里发白。

正文卡片的圆角统一取 `--dsw-radius-lg`（16px，与文件改动卡片同档），描边和两层柔光直接用宿主的 `--dsw-elevation-panel`，描边色随主题落在宿主的 `--dsw-alias-border-l4` / 深色 `-l3` 上。配置卡片另用 `--dsw-radius-xl`（20px）与 `--dsw-alias-bg-layer-2`，与宿主设置页的卡片同档。

`markdown.css` 用原生 CSS 嵌套按功能 attribute 分组，把「助手正文（排除 reasoning）与预览」的共享门控只写一次；`scripts/css-rules.mjs` 在测试里把嵌套规则展开成扁平选择器后继续检查门控、排除 reasoning 与 `data-np-*` 对应关系。Windows 高对比下另有 `@media (forced-colors: active)` 规则，给引用、表格外框、代码块、图片、行内代码描边、文件改动与 presented 卡片补 `1px solid CanvasText`，普通模式不受影响。

## 模型体验

不注册工具、不改系统提示、不往模型上下文里加任何东西：模型看到的一切与不装这个插件时相同，装与不装只差页面上的装饰。

## 限制

- 会话头部只在会话存在多个视图时生效；空白会话和没有标签的页面保持宿主原样。
- 头部布局依赖宿主的语义属性与 `display: contents` 的拍平。宿主改结构或改头部高度时样式会静默失效——`scripts/test-anchors.mjs` 去宿主源码里确认这些属性还在。
- 窗口让位跟随宿主的 `--dsh-frame-leading-clearance`。宿主不再发布这个变量时，侧边栏收起状态下的标题会回到 20px 的起始位置。
- 会话区域低于 520px 时使用宿主双行布局，标签由宿主折叠到「更多会话视图」。
- 正文装饰作用于助手回答和本插件的 Markdown 预览。文件改动卡片与 presented 卡片的描边在对话末尾查看。
- 图片描边只覆盖助手正文里的 Markdown 图片；用户消息里的附件缩略图属于另一套组件，不在作用范围内。
- 面板底色是插件唯一自有的颜色；宿主调整中性色时这里不会跟随，改色要改 `tokens.css`。
- 不提供配色开关：标题与列表标记在浅色下固定用链接蓝与主文字的混色，深色沿用宿主链接蓝；面板底色固定。旧版的分级蓝阶已移除。
- 翻译兼容层在构建时按精确字符串改写 DSH `0.3.0-rc.2` 官方翻译组件的源码。升级 DSH 时必须同步更新锁定的官方版本、替换串和 SHA-256 清单，否则 `build-translation` 会带着文件清单失败，不会静默拿新上游构建。
- 「打开官方翻译插件页」依赖宿主可选服务 `pluginNavigation`；服务未提供时不显示入口，只保留文字说明。
- 行高、段落间距、标题字号与上下间距沿用宿主原样；行内代码只改底色、描边与投影，字体与字号仍是宿主的。

## 验证

```sh
cd plugins/dsh-native-plus && pnpm check
```

`check` = `typecheck` + `build` + 九个自检 + `assert:lib-untracked`：

- `smoke-host.mjs` 验证宿主配置字段（不再包含已删除的 `workspaceActivity`）、默认值、动态更新和 `auto: false` 的登记。
- `test-upstream-pin.mjs` 核对两个官方翻译 `devDependencies` 精确为 `0.3.0-rc.2`、补丁源文件哈希清单与当前安装一致，并验证版本错误、源文件篡改、清单缺文件时报错清晰。
- `test-translation.mjs` 验证官方偏好继承、停用、凭据绑定、取消、会话记录写入、HTTP 401 / 超时 / 超长 / 非法 JSON / 截断 / 未配置等失败摘要与本地化提示，并用不同的会话存储模块实例覆盖本地链接安装。
- `test-projection.mjs`：开关脏值的收拢（非布尔退回默认、关掉的值原样保留）、每个开关只影响自己的属性、行内代码父子项的约束、卸载后不留痕迹。
- `smoke-client.mjs` 按 Web shell 的方式装载 `lib/client.js`，验证四张样式表的归属、配置投影、配置卡片注册和服务声明；覆盖只读说明、恢复默认的逐字段写回 / 部分失败重试 / 保存中禁用、可选 `pluginNavigation.openBundle` 入口及其缺失分支、`translationPanel` 注入 hook 的挂载与清空、翻译失败原因文案。
- `assert-host-manifests.mjs`：两个宿主子入口各有自己的清单，与包根不同名、不声明 `dsh`，包根仍是唯一的客户端来源。
- `test-tokens.mjs` 读取包依赖提供的宿主主题令牌，核对标题与列表标记的浅色混色与深色覆写、面板底色固定且深色有覆盖、两套主题下对比度都达到 4.5:1（浅色约 5.34:1、深色约 7.83:1），并用旧的原生链接蓝低于 4.5:1 作为反例；另检查 forced-colors 回退覆盖全部阴影装饰。验证另一份宿主源码时，把 `DSH_THEME_CSS` 指向它的 `packages/client/ui-theme/src/styles/design-platform.css`。
- `test-anchors.mjs`：tokens / markdown / header 三张页面样式表都挂在根属性下（card.css 是插件自己的设置卡样式）；先用 `css-rules.mjs` 展开原生 CSS 嵌套再检查样式表用到的 `data-np-*` 属性与投影表一一对应、助手正文规则同时带功能门控并排除 reasoning、拍平头部的规则保留宿主窗口让位、宿主头部与正文的语义属性仍存在、表格仍被一层 div 包住、没有哈希类名、文档里写死的数字与实际一致。
- `test-header-browser.mjs` 用无头 Chrome 加载宿主令牌、与宿主等价的头部结构与三张样式表，检查宽列头部约 50px 单行与「标题 → 更多 → 标签 → 工具栏 → 角落」顺序、96px 窗口让位、窄列回退宿主双行、深色布局不漂移，并用 `forced-colors` 模拟核对 1px 边框；找不到 Chrome 时跳过这一条。
- `assert-lib-untracked.mjs`：`lib/` 是构建镜像，不入 git。

宿主源码可通过 `DSH_SOURCE` 指定源码 checkout 或包含 `node_modules` 的发行版目录。未指定且找不到相邻 checkout 时跳过宿主源码断言。

在浏览器中打开已有会话。宽列检查头部单行、标签靠右和标题旁的「更多操作」。缩窄窗口或展开侧栏后，检查头部回到双行，并用键盘打开「更多会话视图」。正文样式可在同一会话检查。
