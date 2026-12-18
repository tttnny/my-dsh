# @lynn123411/dsh-theme

界面与主题一体化插件：浅色暖白蓝黑配色与内置 Claude 字体、会话头部与 Markdown 正文增强（含第三方思考过程翻译），以及左侧边栏悬停预览与工作区运行标记。详情页使用官方 `SegmentedTabs` 左右滑块分为「外观 / 对话 / 侧边栏」三页独立配置。

## 概述

- **暖白蓝黑配色**（浅色模式生效，深色模式完全保留宿主原生配色）：以暖白纸面 `#F9F8F7` 为主画布，搭配暖浅灰侧栏 `#F4F3F1`、暖白浮层 `#FEFEFD` / `#F6F5F2`、暖石代码块 `#F4F2EE` 与暖墨字阶 `#262523` / `#5D5B57`。采用蓝黑各司其职的强调策略：主行动按钮采用柔和官方炭黑 `#242321`（悬停 `#383633`），开关、链接、聚焦环、选中态、Tab 指示器与用户对话气泡采用 DSH 官方蓝（`#4176E6` / `#3B6FDE` / `#3263D1`），并同步联调 Markdown 增强面板与 macOS 桌面端侧栏材质。
- **Claude 字体**：可独立开关，并按助手回复（Anthropic Serif + Noto Serif SC）、界面与输入（Anthropic Sans + Noto Sans SC）、代码（Anthropic Mono + Noto Sans SC）与首屏预加载分别控制；外观设置中用户保存的字体仍然优先。
- **会话头部与 Markdown 增强**：宽窗口将对话 / 轨迹 / 统计放到头部右侧，「更多操作」移至标题旁；窄窗口沿用原生布局。统一正文标题与列表、引用卡片、表格卡片、代码块、分隔线、图片、文件改动卡片、交付文件卡片和行内代码，支持总开关、实时预览、一键恢复默认以及 `forced-colors` 高对比回退。
- **思考过程翻译**：内建 `native-plus-translator` 与 `native-plus-cot-translation` 宿主子组件，在官方「思考过程机器翻译」设置页接入第三方 OpenAI Chat 兼容接口（API Key 存于宿主凭据存储，支持连通性测试），并可在对话分页直达设置。
- **左侧边栏增强**：工作区折叠且内部有会话或子代理运行时，在行尾显示官方蓝呼吸圆点或运行数量胶囊角标；侧边栏收起后悬停展开按钮或按 `Alt+↓` 可临时展开，`Esc` 关闭，点击图钉固定，并支持自定义悬停延迟与折叠状态记忆。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-theme
```

在「插件 → 已安装 → 界面与主题」通过顶部的「外观 / 对话 / 侧边栏」滑块切换配置分组，所有开关即时生效，无需重启；停用插件后所有样式、预加载链接、字体路由、对话投影、侧边栏监听与槽位注册都会一并撤销。

## 配置

所有 25 项配置统一归属 `dsh-theme` 命名空间（均为 `volatile`），通过详情页三页滑块配置卡管理：

- **外观**：`warm`（默认开）、`fonts`（默认关）、`serif` / `sans` / `mono` / `preload`（默认开），带实时字体样张。
- **对话**：`headerTabs`（默认开）、`markdown` 总开关（默认开）及子项（`headingList` 关，`quotes` / `tables` / `codeBlocks` / `rules` / `images` / `changedFiles` / `presentedFiles` / `inlineCode` / `inlineCodeTint` 开，`inlineCodeStroke` 关）、`thirdPartyTranslation`（默认开），带 Markdown 实时预览、一键恢复默认与翻译设置直达按钮。
- **侧边栏**：`workspaceActivity` / `hoverPreview` / `rememberCollapsed`（默认开）、`hoverOpenDelayMs`（默认 `80` ms，0–1000 整数）与 `hoverCloseDelayMs`（默认 `220` ms，0–1000 整数）。

## 实现

- **宿主半边**：`src/index.ts` 提供 `/dsh-theme` 字体静态路由（异步并发预热、SHA-256 ETag/304、白名单守卫）、`settings.configure({ auto: false })` 与 `thirdPartyTranslation` 门控服务 `nativePlusTranslation`；`cordis.patch.yml` 装配主插件、`./translator` 与 `./cot-translation` 三个宿主入口，`package.json` 导出 `./typert`。
- **浏览器半边**：`src/client/index.ts` 负责暖白配色与字体预加载投影、`data-native-plus` 对话增强投影、侧边栏悬停预览 / 折叠记忆 / 工作区运行标记、以及 `plugins.bundle.config` 三页滑块配置卡；`build.mjs` 将第三方思考过程翻译客户端扩展与主客户端打包在一起。

## 模型体验

无（不改动模型提示词、工具列表或对话请求载荷）。

## 限制

- 三个 Anthropic 字体只有 Regular 400，英文粗体与斜体由浏览器合成；侧栏终端由 xterm 自行读取 `terminalFontFamily`，不在本插件字体覆盖范围内。
- Anthropic 字体为专有字体，许可说明见 [THIRD_PARTY_NOTICES.md](docs/THIRD_PARTY_NOTICES.md)；内置翻译兼容子入口锁定上游 `0.3.0-rc.4` 源码 SHA-256，构建产物目录随附其 `LICENSE`。
- 首次从无 `./typert` 导出的旧版升级启用第三方思考过程翻译时，需重启 DSH Host 让 `typert-loader` 加载新协议清单；宿主侧边栏槽位或 DOM 锚点变化时，悬停预览会自动降级并在侧边栏分页给出原因说明。

## 验证

```sh
cd plugins/dsh-theme && pnpm check
```

覆盖 TypeScript 类型检查、构建、宿主烟测、样式与字体栈测试、字体文件 `cmap` 校验、上游翻译源码 SHA-256 锁定校验、第三方翻译全链路测试、对话投影测试、侧边栏活动标记测试、三页客户端烟测、宿主子入口清单检查与 `lib/` 未跟踪检查。
