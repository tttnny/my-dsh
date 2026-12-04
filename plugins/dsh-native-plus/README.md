# @lynn123411/dsh-native-plus

在 DSH 自带的蓝白黑之上，把对话正文的装饰整理得更像一本正经的书，并让侧边栏的工作区行显示「里面有会话在跑」。配色一个字不改。

## 概述

插件做两件事，都不碰颜色：

- **正文装饰**：六级标题按宿主蓝阶从深到浅排；引用是一条蓝竖线加一层浅蓝底，外框与表格同款；表格装进一张描边发丝线、带两层投影的圆角卡片，表头填浅蓝；代码块外框与表格同款、圆角比宿主小一档；分隔线两端淡出；列表标记换成等宽字体取链接蓝，无序列表的圆点加大一号；对话末尾的文件改动卡片也换成同一套卡片描边。
- **侧边栏运行标记**：某个工作区里有会话在跑（含子代理）时，该工作区行右端亮起一个 6px 的圆点，缓慢明暗呼吸；工作区折叠着也看得到，鼠标悬停到这一行、或打开这一行的菜单时让位给同一位置的操作条。

蓝阶、纸面、语法色全部读宿主自己的令牌，深浅两套主题自动跟随，没有第二份深色表要维护。行高与段落间距沿用宿主原样，插件不为它们提供可调项；行内代码默认只把底色压深一点，描边与柔光默认关闭。

正文的每一项装饰都能单独开关；行内代码的开关打开后，再展开「加深灰色」与「描边样式」两个子项。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-native-plus
```

这条命令把包名写进 profile 的 `dependencies` 与 `dsh.profile.bundles`，包内 `cordis.patch.yml` 随之插入一条 root loader entry（`id: dsh-native-plus`）。

开关就是这条 loader entry：在插件页或 `plugin_manager` 里把它关掉，样式表按 `data-plugin` 归属键整批删掉，`<html>` 上的属性一并撤掉，页面回到宿主原本的样子；重新打开时重新注入。行 id 同时是配置命名空间：宿主 `Config` 与浏览器 `ctx.configForms.get('dsh-native-plus')` 读写的是同一份值。

## 配置

配置界面在宿主「插件」页本插件的详情页上。

全部 11 个字段写在 [src/client/schema.ts](./src/client/schema.ts) 里，宿主 schema 与配置卡片共用这些定义。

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
| 工作区运行标记 | 开 / 关 | 开 | 控制工作区圆点与无障碍描述。 |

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
| `data-np-activity` | 工作区运行标记开关 |

字段都标了 `.volatile()`：改它们不重挂这条 loader entry。投影订阅本插件那一行的配置表单，值变了只改 `<html>` 上的属性，样式表不重建。宿主没服务这份配置时卡片整块不出现。插件同时用 `ctx.settings.configure({ auto: false })` 关掉内核按 schema 自动生成的那份设置页，避免同一批字段在设置页上出现第二次。

## 实现

### 装配

这一行同时承载两个半边：

- **宿主半边**（`lib/index.js`）：由字段表生成 `Config` 的形状，并登记 `settings.configure({ auto: false })`——配置界面在「插件」页上，不让内核按 schema 再生成一份同字段的设置页。
- **浏览器半边**（`lib/client.js`）：注入四张样式表（tokens / markdown / card / sidebar）、把配置投影到 `<html>` 上、在「插件」页上挂配置卡片、给侧边栏工作区行打运行标记。

声明的服务：宿主半边只要 `settings`；浏览器半边要 `configForms`（读本插件那一行的配置）、`slots` 与 `locale`（画卡片）。侧边栏标记通过 `ctx.inject` 声明 `workspaces`、`sessions`、`uiSession` 与 `uiSession.sessionStatus`。这几项服务挂载后，插件才开始同步运行标记。本插件**不声明 `theme`**：它不碰宿主的主题通道。`package.json` 的 `dsh.client.inject` 另列了它依赖的插件契约包，两层都要声明，漏一层整条 loader entry 会静默变成 failed。

样式表按「包名/文件名」拼归属键写在 `data-plugin` 与 `data-plugin-css` 上：热更时新内容覆盖旧标签，卸载时整批删。

### 正文装饰的作用范围

正文层只作用于助手回答的正文（`[data-chat-flow-kind='assistant-step']`）：推理块用同一个 flow kind，但它带 `data-chat-group-part='reasoning'`，被排除在外——推理行要保持宿主的小字号与紧凑行距；工具行的 flow kind 是 `tool-call`，宿主本来就不在里面放 markdown 元素。

行高、段落间距与列表缩进全部沿用宿主，插件不再覆盖，也没有对应的可调项。行内代码默认只把底色压深一点；打开「描边样式」后，才把边框换成宿主 elevation 的发丝色并加两层极淡柔光。字体与字号始终是宿主的。标题的上下间距、字号档位与着色仍由本插件负责。

文件改动卡片不在正文层里，它挂在宿主自己的 `data-changed-files` 根上，只换外框：宿主的 0.5px 边框让位给 `--dsw-elevation-panel` 的描边与两层柔光，圆角、底色、内部排版都不动。

装饰全部用「宿主的数据属性 + 元素名」两层选择器：宿主正文的类名是 CSS Modules 的哈希串，换一次构建就变，不能当锚点。用到的锚点只有 `data-chat-flow-kind`、`data-chat-group-part`、`data-code-block-banner`、`data-line-numbers`、`data-row-key` 这类语义属性。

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

### 侧边栏运行标记

某个工作区里有会话在跑时，该工作区行右端出现一个 6px 的灰点，缓慢明暗呼吸；鼠标悬停到这一行、或打开这一行的菜单时让位给同一位置的操作条（更多 / 新建会话）。系统设了「减少动态效果」时留一个静止的点。

判据与宿主侧边栏会话行的「进行中」完全一致（宿主 `ui-workspace` 的 `tree.ts`）：

| 事实 | 来源 |
| --- | --- |
| 回合在跑 | 优先读 `uiSession.sessionStatus` 的实时 `running`，状态未知时读 `sessions.list` 的会话摘要 |
| 子代理在跑 | 从 `projectionsBySession[父会话].values.subagentCatalog` 找到子代理，再用相同的状态判据 |
| 会话属于哪个工作区 | `workspaces.list` 的 `items[].sessionIds`；不在任何工作区的归未分组桶 |

宿主折叠工作区时不渲染里面的会话行，所以判据在 [src/client/workspace-activity.ts](./src/client/workspace-activity.ts) 里算。运行时行上附加屏幕阅读器可读的描述，保留宿主已有的 `aria-label` 和 `aria-describedby`；停止、关闭开关或卸载时撤掉插件自己的描述。语言随宿主语言切换。侧边栏列表挂载后，`MutationObserver` 只观察 `[data-sidebar-list-area]` 内的工作区行和祖先的直接子节点变化。列表或工作区行被替换时补回标记。

## 模型体验

不注册工具、不改系统提示、不往模型上下文里加任何东西：模型看到的一切与不装这个插件时相同，装与不装只差页面上的装饰。

## 限制

- 只改助手正文的装饰：推理块、工具行、侧边栏会话行与设置页都不受影响。
- 装饰依赖宿主那几个不带哈希的语义属性。宿主改名时样式不会报错，只会静默不生效——`scripts/test-anchors.mjs` 去宿主源码里逐个确认它们还在。
- 表格外框挂在宿主包住表格的那层 div 上（`:has(> table)`）。宿主不再给表格包这一层时，外框静默消失，表格退回原来的样子；`scripts/test-anchors.mjs` 会去宿主源码里确认这层结构还在。
- 侧边栏运行标记随宿主的会话状态服务和工作区列表挂载。
- 不提供配色开关：颜色全部来自宿主令牌，插件没有自己的色板可以调。
- 行高与段落间距沿用宿主原样；行内代码只改底色、描边与投影，字体与字号仍是宿主的。

## 验证

```sh
cd plugins/dsh-native-plus && pnpm check
```

`check` = `typecheck` + `build` + 五个自检 + `assert:lib-untracked`：

- `smoke-host.mjs`：真 cordis `Context` + 真 settings 服务的登记面，断言宿主半边只声明配置形状并登记 `auto: false`，且字段集与 `src/client/schema.ts` 的 `SWITCHES` 一一对上。
- `test-projection.mjs`：开关脏值的收拢（非布尔退回默认、关掉的值原样保留）、每个开关只影响自己的属性、行内代码父子项的约束、卸载后不留痕迹。
- `smoke-client.mjs`：按 Web shell 的方式装载 `lib/client.js`，验样式表归属键、投影落点、卡片注册进 `plugins.bundle.config` 且 key 是包名、主题通道一次都没被碰、运行标记按实时状态和完整归属落到正确的行上（同组并发、子代理、未分组、侧边栏挂载与重建、卸载），并带一条「未声明服务读取必须抛」的反例断言。
- `test-tokens.mjs` 读取包依赖提供的宿主题令牌，核对标题六档使用变量、两套主题的蓝阶端点均达到 4.5:1。验证另一份宿主源码时，把 `DSH_THEME_CSS` 指向它的 `packages/client/ui-theme/src/styles/design-platform.css`。
- `test-anchors.mjs`：宿主锚点仍存在、表格仍被一层 div 包住、没有哈希类名、文档里写死的数字与实际一致。
- `assert-lib-untracked.mjs`：`lib/` 是构建镜像，不入 git。

锚点自检要能找到宿主源码（`DSH_SOURCE` 或仓库同级的 `../github/deepseek-harness`），找不到时这一条跳过而不是失败。

浏览器里验收：打开任意会话，正文的标题应是蓝色、引用带蓝竖线、表格与代码块都是带发丝描边和投影的圆角卡片（引用同款）、无序列表圆点比宿主大一号；侧边栏找一个有会话在跑的工作区，行右端应有一个呼吸的圆点；把鼠标移到那一行，圆点让位给操作条。
