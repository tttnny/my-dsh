# @lynn123411/dsh-native-plus

沿用 DSH 的配色，调整对话正文的标题、引用、表格、代码块、列表和分隔线，以及对话末尾的文件改动卡片。

## 概述

六级标题按宿主蓝阶从深到浅排列。引用带浅蓝底和蓝色竖线。表格、引用、代码块和文件改动卡片使用同款细描边，表头填浅蓝。分隔线两端淡出，列表标记用链接蓝，无序列表的圆点加大一号。

蓝阶、纸面、语法色全部读宿主自己的令牌，深浅两套主题自动跟随，没有第二份深色表要维护。行高与段落间距沿用宿主原样，插件不为它们提供可调项；行内代码默认只把底色压深一点，描边与柔光默认关闭。

正文的每一项装饰都能单独开关；行内代码的开关打开后，再展开「加深灰色」与「描边样式」两个子项。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-native-plus
```

这条命令把包名写进 profile 的 `dependencies` 与 `dsh.profile.bundles`，包内 `cordis.patch.yml` 随之插入一条 root loader entry（`id: dsh-native-plus`）。

在插件页或 `plugin_manager` 停用这条 loader entry 时，插件移除自己插入的样式表和写在 `<html>` 上的属性。重新启用时重新注入。行 id 同时是配置命名空间，宿主 `Config` 与浏览器 `ctx.configForms.get('dsh-native-plus')` 读写的是同一份值。

## 配置

配置界面在宿主「插件」页本插件的详情页上。Markdown 预览随开关即时变化，对话正文使用宿主已确认的配置。保存失败时保留草稿，可以点「重试」。

界面上的 10 个字段写在 [src/client/schema.ts](./src/client/schema.ts) 里，宿主 schema 与配置卡片共用这些定义。

| 字段 | 范围 | 默认 | 说明 |
| --- | --- | --- | --- |
| 标题装饰 | 开 / 关 | 开 | 标题的蓝阶、字号档位与上下间距。 |
| 引用卡片 | 开 / 关 | 开 | 引用的底色、蓝竖线与卡片外框。 |
| 表格卡片 | 开 / 关 | 开 | 表格的卡片外框、表头浅蓝与单元格边距。 |
| 代码块 | 开 / 关 | 开 | 代码块外框、标题条与行号颜色。 |
| 列表标记 | 开 / 关 | 开 | 项目符号的字体、颜色与大小。 |
| 分隔线 | 开 / 关 | 开 | 分隔线的渐变与间距。 |
| 文件改动卡片 | 开 / 关 | 开 | 对话末尾「已编辑 N 个文件」那张卡片的外框描边。 |
| 行内代码 | 开 / 关 | 开 | 行内代码的总开关，打开后展开下面两项。 |
| 加深灰色 | 开 / 关 | 开 | 把行内代码的底色压深一点。 |
| 描边样式 | 开 / 关 | 关 | 行内代码的卡片描边与柔光。 |

前六项与「行内代码」各自独立；「加深灰色」「描边样式」只在行内代码的父项打开时生效。旧配置缺少开关时沿用默认值。

投影写一组根属性：

| 名字 | 作用 |
| --- | --- |
| `data-native-plus` | 插件生效标记 |
| `data-np-headings` | 标题装饰 |
| `data-np-quotes` | 引用卡片 |
| `data-np-tables` | 表格卡片 |
| `data-np-code` | 代码块 |
| `data-np-lists` | 列表标记 |
| `data-np-rules` | 分隔线 |
| `data-np-changed-files` | 文件改动卡片 |
| `data-np-inline-tint` | 行内代码：加深灰色（父子都打开时才有） |
| `data-np-inline-stroke` | 行内代码：描边样式（父子都打开时才有） |

字段都标了 `.volatile()`，修改时直接更新 `<html>` 上的属性。宿主提供配置服务时，插件详情页会显示配置卡片。

工作区运行标记现由[左侧边栏增强](../dsh-sidebar-plus/README.md)提供。Markdown 增强的宿主配置保留旧 `workspaceActivity` 值，供左侧边栏增强读取已有偏好。

## 实现

### 装配

这一行同时承载两个半边：

- **宿主半边**（`lib/index.js`）：由字段表生成 `Config` 的形状，并登记 `settings.configure({ auto: false })`——配置界面在「插件」页上，不让内核按 schema 再生成一份同字段的设置页。
- **浏览器半边**（`lib/client.js`）注入三张样式表（tokens / markdown / card），把配置投影到 `<html>`，并在「插件」页挂配置卡片。

宿主半边使用 `settings`。浏览器半边使用 `configForms` 读配置，通过 `slots` 与 `locale` 挂载配置卡片及翻译。`package.json` 的 `dsh.client.inject` 声明客户端依赖的插件契约包。

样式表用 `data-plugin` 与 `data-plugin-css` 标记来源，卸载时按本次挂载插入的实际节点移除。

### 正文装饰的作用范围

正文层只作用于助手回答的正文（`[data-chat-flow-kind='assistant-step']`）：推理块用同一个 flow kind，但它带 `data-chat-group-part='reasoning'`，被排除在外——推理行要保持宿主的小字号与紧凑行距；工具行的 flow kind 是 `tool-call`，宿主本来就不在里面放 markdown 元素。

行高、段落间距与列表缩进全部沿用宿主，插件不再覆盖，也没有对应的可调项。行内代码默认只把底色压深一点；打开「描边样式」后，才把边框换成宿主 elevation 的发丝色并加两层极淡柔光。字体与字号始终是宿主的。标题的上下间距、字号档位与着色仍由本插件负责。

文件改动卡片不在正文层里，它挂在宿主自己的 `data-changed-files` 根上，只换外框：宿主的 0.5px 边框让位给 `--dsw-elevation-panel` 的描边与两层柔光，圆角、底色、内部排版都不动。

装饰通过元素名和宿主的语义属性定位，包括 `data-chat-flow-kind`、`data-chat-group-part`、`data-code-block-banner` 和 `data-line-numbers`。

### 颜色从哪里来

本插件不拥有任何颜色。它只给宿主的令牌起名字，然后再用一次：

| 用途 | 取值 |
| --- | --- |
| 标题 h1 | `--dsw-static-blue-800`（深色下 `-300`） |
| 标题 h6 | `--dsw-static-blue-600`（深色下 `-500`） |
| 标题 h2–h5 | 上面两端之间按 80% / 60% / 40% / 20% 插值 |
| 引用竖线、列表标记 | `--dsw-alias-link` |
| 引用底、表头底 | 由 `--dsw-alias-link` 与 `--dsw-alias-bg-base` 混出 |
| 行内代码底 | `--dsw-alias-markdown-inline-code` 混入 6% 黑 |
| 行内代码描边 | `--dsw-elevation-stroke-color` |
| 行内代码柔光 | 宿主黑色，浅色混 14% / 8%、深色 60% / 40% |
| 代码块底与标题条 | `--dsw-alias-markdown-code-block` / `-banner` |
| 语法高亮 | 宿主的 `--shiki-token-*`，插件一个字都不写 |

蓝阶端点随深浅模式切换，中间的四档在各自主题的两端色值之间等距插值。对比度自检读取目标宿主的标题蓝阶与正文背景，逐个主题核对两端是否达到 WCAG AA 的 4.5:1。

表格、引用、代码块三张卡片也不自己配色：圆角取内容块的 `--dsw-radius-md`（与图片同档），描边和两层柔光直接用宿主的 `--dsw-elevation-panel`，描边色随主题落在宿主的 `--dsw-alias-border-l4` / 深色 `-l3` 上。

蓝阶取饱和的 `--dsw-static-blue-*`，不取 `--dsw-static-deepseek-*`：后者最深的一档停在藏青（#283142），饱和度过低，浅色下看上去接近黑色。

## 模型体验

不注册工具、不改系统提示、不往模型上下文里加任何东西：模型看到的一切与不装这个插件时相同，装与不装只差页面上的装饰。

## 限制

- 正文装饰作用于助手回答和本插件的 Markdown 预览。文件改动卡片的外框效果在对话末尾查看。
- 装饰依赖宿主那几个不带哈希的语义属性。宿主改名时样式不会报错，只会静默不生效——`scripts/test-anchors.mjs` 去宿主源码里逐个确认它们还在。
- 表格外框挂在宿主包住表格的那层 div 上（`:has(> table)`）。宿主不再给表格包这一层时，外框静默消失，表格退回原来的样子；`scripts/test-anchors.mjs` 会去宿主源码里确认这层结构还在。
- 不提供配色开关：颜色全部来自宿主令牌，插件没有自己的色板可以调。
- 行高与段落间距沿用宿主原样；行内代码只改底色、描边与投影，字体与字号仍是宿主的。

## 验证

```sh
cd plugins/dsh-native-plus && pnpm check
```

`check` = `typecheck` + `build` + 五个自检 + `assert:lib-untracked`：

- `smoke-host.mjs` 验证宿主配置字段、默认值、动态更新和 `auto: false` 的登记，并检查保留的旧运行标记能读出已保存的关闭值。
- `test-projection.mjs`：开关脏值的收拢（非布尔退回默认、关掉的值原样保留）、每个开关只影响自己的属性、行内代码父子项的约束、卸载后不留痕迹。
- `smoke-client.mjs` 按 Web shell 的方式装载 `lib/client.js`，验证样式表归属、配置投影、配置卡片注册和服务声明。
- `test-tokens.mjs` 读取包依赖提供的宿主题令牌，核对标题六档使用变量、两套主题的蓝阶端点均达到 4.5:1。验证另一份宿主源码时，把 `DSH_THEME_CSS` 指向它的 `packages/client/ui-theme/src/styles/design-platform.css`。
- `test-anchors.mjs`：宿主锚点仍存在、表格仍被一层 div 包住、没有哈希类名、文档里写死的数字与实际一致。
- `assert-lib-untracked.mjs`：`lib/` 是构建镜像，不入 git。

锚点自检要能找到宿主源码（`DSH_SOURCE` 或仓库同级的 `../github/deepseek-harness`），找不到时这一条跳过而不是失败。

在浏览器中打开包含这些元素的会话，检查蓝色标题、引用的蓝色竖线、表格与代码块的圆角描边和投影，以及无序列表的大圆点。
