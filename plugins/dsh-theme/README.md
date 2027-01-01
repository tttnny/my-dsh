# @lynn123411/dsh-theme

界面与主题插件：暖白与护眼绿配色、Claude 字体预设、聊天与文件卡片样式、单行会话头、左侧边栏悬停预览、工作区运行标记与折叠侧栏运行徽标。配置页分为「外观」「聊天与文件样式」「界面与侧边栏行为」「样式预览」四组，共 7 个布尔开关；顶部提供「恢复默认值」按钮。正文排版与引用块形态交还 DSH 原生样式，引用竖线沿用插件当前配色的强调色。

## 概述

- **外观**：`palette` 可选 **DSH原生**、**暖白** 或 **护眼绿**（下拉菜单）。暖白与护眼绿通过宿主 `ThemeRuntime.overrideTokens` 挂浅色 token 覆盖层，切到深色时撤层保留宿主原生配色。`fontPreset` 可选 **DSH 原生字体** 或 **Claude 字体**，作用于回复、界面与代码；两组下拉合并在同一张外观卡片中，字体样例精简为一处。
- **原生排版与引用竖线**：标题字号/字重/行高、段落间距、列表缩进、行内代码样式、`text-autospace` 与引用块几何（`margin`、`padding-left`、字色、伪元素圆头竖条）全部跟随宿主原生 MarkdownText。插件只把官方 token `--dsw-alias-markdown-quote-bar` 映射到 `--np-quote-bar`：暖白下 `#1d4bb3`、护眼绿下 `#4176e6`、原生配色与深色下跟随 `var(--dsw-alias-link)`，不覆盖引用卡片背景、阴影或内边距。
- **聊天与文件样式**（4 个开关，浅色/深色均生效，内部使用 `--dsw-alias-*` 语义 token）：
  - `blocks`（块级内容卡片）：表格圆角外框、表头/表身底色与图片柔和阴影；不含引用块与排版。旧 `tables`、`images` 键映射到本开关。
  - `codeBlocks`（代码块样式）：代码卡片阴影、标题栏底色、标题栏发丝分隔线与行号颜色。
  - `bubbles`（用户消息气泡）：用户、引导消息及发送中/排队消息（`[data-message-bubble]` 在 `[data-submission-echo]`、`[data-pending-steering]`、`[data-inbox-admitting]` 容器下同样命中，消除状态切换闪边框）与提问回复气泡的描边、阴影和文字层次。旧 `questionReply` 合并进本开关。
  - `changedFiles`（交付文件卡片）：变更文件与呈现文件卡片的边框、阴影、悬停与统计颜色。预览卡使用与官方 `ChangedFiles` 同构的 DOM 结构（`data-changed-files` 根属性 + 真实 header/tile/titles/stat 层级），插件样式用 `data-changed-files` 与结构选择器而非构建哈希类名。旧 `presentedFiles` 合并进本开关。
- **界面与侧边栏行为**（3 个开关）：`headerTabs`（单行会话头，药丸选中底色并精准清除选中标签宿主 2px `::after` 下划线；宽屏按标题/面包屑 → `contextMenu`「…」→ 会话标签 → utilities → corner 顺序排列，窄宽同样保留药丸 margin/min-height）、`workspaceActivity`（工作区运行标记与折叠侧栏运行总数徽标：0 隐藏、1 圆点、多个数字）、`hoverPreview`（左侧栏悬停预览）。
- **基础样式与已移除项**：文本选区色为固定基础配色，跟随当前配色/语义 token；原 `settingsNav`（设置导航当前项描边）的开关、投影属性和对应 CSS 规则均已移除，`processActivity` 的开关与投影属性也已移除（旧键只保留 schema 读取兼容）；思考、工具调用等过程行仍固定按配色 token `--dsh-np-process-ink` 弱化（暖白 `#949087`、护眼绿 `#859685`，原生配色与深色回落 `--dsw-alias-label-tertiary`），悬停或聚焦时回到 `--dsw-alias-label-secondary`。
- **即时保存与恢复默认值**：所有开关和下拉即时写入生效。「恢复默认值」按钮通过一次 `form.mutate` 写回全部 `DEFAULT_THEME_CONFIG` 字段（并在同一批次清回旧镜像键默认值），当前配置与默认一致时按钮置灰，写入失败沿用 `.my-dsh-config-alert` 错误提示与重试，不伪造本地状态。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-theme
```

开关集中在「聊天与文件样式」（块级内容卡片、代码块样式、用户消息气泡、交付文件卡片）与「界面与侧边栏行为」（单行会话头、工作区运行标记与折叠侧栏徽标、悬停预览）两组，共 7 个，另在「外观」组提供配色与字体下拉，顶部可一键恢复默认值。

## 配置

```text
palette            native | warm | green   默认 warm
fontPreset         native | claude          默认 native
blocks             boolean                  默认 true（块级内容卡片）
codeBlocks         boolean                  默认 true（代码块样式）
bubbles            boolean                  默认 true（用户消息气泡，合并 questionReply）
changedFiles       boolean                  默认 true（交付文件卡片，合并 presentedFiles）
headerTabs         boolean                  默认 true（单行会话头）
workspaceActivity  boolean                  默认 true（工作区运行标记与折叠侧栏运行总数徽标）
hoverPreview       boolean                  默认 true（左侧栏悬停预览）
```

旧键迁移（`Config` schema 保留旧布尔字段读取兼容但不进 UI）：`typography`、`headings`、`quotes`、`rules` 不参与配置归一化；合并开关 `blocks`/`codeBlocks`/`bubbles`/`changedFiles` 在 `normalizeThemeConfig` 中按固定顺序取值——`tables`/`images`（对 `blocks`）、`questionReply`（对 `bubbles`）、`presentedFiles`（对 `changedFiles`）任一旧子键为 `false` 时优先返回 `false`；其次用合并开关自身的布尔值；若合并开关未给出布尔值而旧 `markdown` 为 `false`，仍把四个聊天与文件开关一并归为 `false`；最后回落默认 `true`。用户在 UI 切换合并开关时同时写入新键与对应旧镜像键，「恢复默认值」也会把对应旧镜像键写回 `true`。`settingsNav` 与 `processActivity` 的旧值不影响投影或样式。

## 实现

- **宿主半边**：`src/index.ts` 提供 `/dsh-theme` 字体路由。文件按请求懒加载、单文件结果缓存；构建期内容哈希同时写入 `?v=` URL、ETag 与 immutable 缓存头。
- **浏览器半边与样式合并**：常驻 `<style>` 标签合并为 3 个（`base.css` 基础控件/字体/配色 token、`conversation.css` 聊天与会话头增强、`sidebar.css` 侧边栏样式），仅在激活时挂载、停用时全部移除。`ENHANCEMENT_THEME` 由 `stylesheet.ts` 中的统一作用域函数按 `data-native-plus` 与 `data-np-blocks` / `data-np-code` / `data-np-bubbles` / `data-np-changed-files` / `data-np-header-tabs` 属性生成，不再包含 `body:not([data-ds-dark-theme])` 浅色门控；markdown 容器选择器收敛为 `div[class*='_markdown']`。源码 CSS 直接写扁平规则，构建时内联 CSS 再经 esbuild `loader: 'css'` 处理，避免原生嵌套在运行时样式表解析失败。
- **字体资产与栈顺序**：字体二进制保留 8 个不变。`Noto Sans SC` 不再进入默认 UI 与 code 字体栈，避免中文 UI 拉取数 MB 内置中文字体；`composeStack` 按「用户具体字体 → 插件西文字体（prose 含 `Noto Serif SC`）→ 用户 generic/默认 fallback」排列，界面中文优先走系统字体，内置 CJK 字体靠 `unicode-range` 与实际栈引用按需加载。静态字体 `cssWeight` 按真实 OS/2 字重精确声明（如 Serif Medium 为 `500` 而非 `400 500`）。
- **宿主边界（只改插件）**：折叠侧栏运行总数徽标通过 `[data-sidebar-toggle]` 上的计数属性与 `::after` 绘制（官方 `sidebar.toggle.badge` 是单占位槽位，已被 `ui-settings-general` 的更新/连接徽标占用）；宿主尚无“临时展开”状态 API 与工作区行级运行徽标 slot，悬停预览与工作区行级运行标记仍通过槽位包装/store 订阅与 DOM 观察实现；单行会话头依赖官方 slot Anchor `display: contents` 层级与稳定 `data-*` 属性做结构 CSS 排布。

## 模型体验

无（不改动模型提示词、工具列表或对话请求载荷）。

## 限制

- 三个 Anthropic 字体只有 Regular 400，英文粗体与斜体由浏览器合成；侧栏终端由 xterm 自行读取 `terminalFontFamily`，不在本插件字体覆盖范围内。
- Anthropic 字体为专有字体，许可说明见 [THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md)。
- 暖白与护眼绿 palette token 层仅在浅色配色下挂载；深色下聊天与侧边栏增强开关仍生效，使用宿主深色语义 token。
- 宿主侧边栏槽位或 DOM 锚点变化时，悬停预览会自动降级并在侧边栏分页给出原因说明。

## 验证

```sh
cd plugins/dsh-theme && pnpm check
```
