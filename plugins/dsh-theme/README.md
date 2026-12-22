# @lynn123411/dsh-theme

界面与主题插件：暖白与护眼绿配色、字体预设、会话样式增强、左侧边栏悬停预览与工作区运行标记。配置面板分为配色、字体、样式增强、聊天区域、界面顶部、全局界面、样式实时预览与侧边栏行为；样式增强总开关单独成组，子开关按区域分类并按可用宽度多列并排。

## 概述

- **配色方案**：`palette` 可选 **DSH原生**、**暖白** 或 **护眼绿**。暖白与护眼绿通过宿主 `ThemeRuntime.overrideTokens` 挂一个仅浅色生效的 token 覆盖层；切到深色时撤层，保留宿主原生配色。护眼绿保留绿色中性面、文字、边框与压暗，强调色沿用 DSH 原生值。
- **字体**：`fontPreset` 可选 **DSH 原生字体** 或 **Claude 字体**，作用于回复、界面与代码。Claude 字体使用内置 Anthropic 字体，外观设置中已保存的字体仍优先。`@font-face` 始终静态存在，未启用角色不会触发下载；选择 Claude 字体时只预加载三个首屏西文字体。
- **会话样式增强**：`markdown` 是单独显示的总开关，控制**聊天区域**与**全局界面**的逐项样式，关闭后这些逐项样式停用。总开关下方分三组：**聊天区域**的 `typography`、`headings`、`quotes`、`tables`、`codeBlocks`、`rules`、`images`、`changedFiles`、`presentedFiles`、`bubbles`、`questionReply`、`processActivity`、`cards`（排版、标题、引用、表格、代码块、分隔线、图片、变更文件、呈现文件、对话气泡、提问回复、过程活动、卡片），**界面顶部**的 `headerTabs`（单行会话头），以及**全局界面**的 `settingsNav`（设置导航）。子开关按可用宽度多列并排；总开关关闭时聊天区域与全局界面的子开关置灰，**界面顶部的 `headerTabs` 独立生效，不受总开关影响**。
- **主题配色**：文本选区等基础配色属于主题基础样式，始终随插件生效，不设开关，不受样式增强总开关影响；会话标签的选中底色属于「单行会话头」，仅在 `headerTabs` 开启时生效。它们跟随当前配色方案：暖白取暖白 token，切到 DSH 原生时回退到宿主原生 `--dsw-alias-*` token。
- **开关按钮**：选中态开关底色固定为黑色，不受样式增强总开关影响。
- **左侧边栏**：`workspaceActivity` 控制运行圆点/数量角标，`hoverPreview` 控制收起状态下的悬停预览。悬停延迟固定为 80 / 220 ms，折叠状态自动记忆。
- 所有开关即时生效。停用插件后，样式、字体层、预加载链接、投影属性和监听都会撤销。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-theme
```

## 配置

```text
palette            native | warm | green       默认 warm
fontPreset         native | claude              默认 native
markdown           boolean                     默认 true（样式增强总开关）
typography         boolean                     默认 true
headings           boolean                     默认 true
quotes             boolean                     默认 true
tables             boolean                     默认 true
codeBlocks         boolean                     默认 true
rules              boolean                     默认 true
images             boolean                     默认 true
changedFiles       boolean                     默认 true
presentedFiles     boolean                     默认 true
bubbles            boolean                     默认 true
questionReply      boolean                     默认 true
processActivity    boolean                     默认 true
cards              boolean                     默认 true
headerTabs         boolean                     默认 true
settingsNav        boolean                     默认 true
workspaceActivity  boolean                     默认 true
hoverPreview       boolean                     默认 true
```

旧版的逐项字体角色、悬停延迟和折叠记忆设置不再读取；行内代码与行内代码描边的子开关和样式已移除。已移除的字体预设仅保留旧配置读取兼容，实际按 DSH 原生字体处理。其余样式增强子开关均默认开启，只写 `markdown` 的旧配置会补齐上述默认值。

## 实现

- **宿主半边**：`src/index.ts` 提供 `/dsh-theme` 字体路由。文件按请求懒加载，单文件结果缓存；构建期内容哈希同时写入 `?v=` URL、ETag 与长期 immutable 缓存头。
- **浏览器半边**：`src/client/index.ts` 只做三件事：把配置映射到根属性，向 `ctx.theme.overrideTokens` 提交暖白或护眼绿层，以及从 `ctx.theme.getTheme().fontFamilies` 读取用户字体偏好。
- `src/client/warm-theme.ts` 保存暖白 token 数据；`src/client/stylesheet.ts` 只导出静态样式和纯函数，不再拼接整张动态 CSS。`ENHANCEMENT_THEME` 由 `data-native-plus`、总开关和逐项 `data-np-*` 属性门控；`headerTabs` 的 `header.css` 改用始终存在的 `data-dsh-theme` + `data-np-header-tabs` 独立门控，不受总开关影响；`THEME_COLOR_CSS` 承载文本选区等基础配色，会话标签的选中底色也由 `data-np-header-tabs` 门控；`src/client/conversation/settings.ts` 的 `projectSettings` 按 `markdown` 与三组 15 个样式增强子开关逐项投影（`headerTabs` 例外，不乘 `markdown`）。
- 表头圆角改用 CSS 裁剪与 `thead` 背景，不再在交互事件里测量高度。横向滚动容器的底色承接表头、`tbody` 恢复表身底色，左右拖动时上半部分颜色保持一致。
- **宿主边界（只改插件）**：宿主当前没有“临时展开”状态 API，悬停预览仍需修改侧栏槽位组件的现有适配。工作区运行标记尚无行级徽标 slot，仍通过 store 订阅和 DOM 观察追加；单行会话头仍依赖结构 CSS 与哈希类名。这些适配等宿主提供正式 API 或 slot 后再上移删除。插件内已将延迟和折叠设置收敛，折叠状态始终记忆。

## 模型体验

无（不改动模型提示词、工具列表或对话请求载荷）。

## 限制

- 三个 Anthropic 字体只有 Regular 400，英文粗体与斜体由浏览器合成；侧栏终端由 xterm 自行读取 `terminalFontFamily`，不在本插件字体覆盖范围内。
- Anthropic 字体为专有字体，许可说明见 [THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md)。
- 宿主侧边栏槽位或 DOM 锚点变化时，悬停预览会自动降级并在侧边栏分页给出原因说明。

## 验证

```sh
cd plugins/dsh-theme && pnpm check
```
