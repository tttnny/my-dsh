# @lynn123411/dsh-theme

在插件详情页切换 Grok 暖白与 DSH 默认配色。暖白仅在浅色模式生效。可独立启用 Claude 字体，分别设置回复、界面、代码字体和首屏预加载。

| 角色 | 字体 | 生效位置 |
| --- | --- | --- |
| 衬线 | Anthropic Serif Web Text | 助手回复的 Markdown、首页大标题 |
| 衬线中文 | Noto Serif SC | 与 Anthropic Serif 同一组，补齐中文与中文标点 |
| 无衬线 | Anthropic Sans Web Text | 界面控件、标签、输入框与用户消息 |
| 无衬线中文 | Noto Sans SC | 与 Anthropic Sans 同一组，补齐界面、输入和代码里的中文 |
| 等宽 | Anthropic Mono Web | 代码块、行内代码、插件页与市场里的代码标签 |

## 概述

暖白配色以暖白纸面 `#F9F8F7` 为主画布，搭配暖浅灰侧栏 `#F4F3F1`、暖白浮层 `#FEFEFD` / `#F7F6F4`、暖石代码块 `#F4F3F0` 与暖墨字阶 `#262523` / `#5D5B57`，并结合 DSH 官方蓝（`#4176E6` / `#3B6FDE`）统一主按钮、开关、选中态、链接与对话气泡。保留宿主字号、行高与布局；仅作用于浅色模式。停用插件会移除配色、字体样式、预加载链接和字体路由。

## 安装与开关

```sh
dsh plugin --profile web add "$PWD/plugins/dsh-theme"
```

发布到 npm 后也可按包名安装。

```sh
dsh plugin --profile web add @lynn123411/dsh-theme
```

在「插件 → 已安装 → 主题与字体」调整配色和字体。开启「使用内置 Claude 字体」后可按角色切换并查看实时样张。外观设置中保存的字体仍然优先。

## 配置

配置卡直接读写本插件行配置（设置命名空间 `dsh-theme`，即时生效，无需重启）：

| 字段 | 默认 | 作用 |
| --- | --- | --- |
| `warm` | 开 | 浅色模式使用 Grok 暖白，关闭后沿用宿主配色 |
| `fonts` | 关 | 启用随包字体，关闭后保留以下偏好且不预加载 |
| `serif` | 开 | 助手回复 Markdown（标题与表格单元格随正文）及首页大标题使用衬线与 Noto Serif SC |
| `sans` | 开 | 界面 `--dsw-font-family` 与 `[data-composer-input]` 输入框使用无衬线与 Noto Sans SC |
| `mono` | 开 | `--ds-font-family-code` 与 `--dsw-font-mono` 使用等宽与 Noto Sans SC |
| `preload` | 开 | 在 `<head>` 预加载已启用角色的 Anthropic 西文 TTF（`rel=preload`、`as=font`、`type=font/ttf`、`crossorigin=anonymous`）；关闭后只由 CSS 按需下载 |

关闭某个角色会同时删除该角色对应的 `@font-face`、字体变量和选择器；三个角色全关时不输出字体 CSS。样张使用当前角色的实时字体栈，随开关即时变化。配置缺省时仅启用暖白配色。

「外观」设置中保存的文本字体和代码字体仍优先：具体字体族排在随包 Anthropic / Noto 字体之前，随包字体排在用户列表的通用族（`sans-serif`、`serif`、`monospace` 等）之前，因此 `Inter, sans-serif` 会得到「Inter → Anthropic → Noto 中文 → sans-serif」的逐级回退；未写通用族时，随包字体后接宿主默认栈。已保存字体为空时直接使用随包字体。旧版的 `--dsh-font-mono` 别名已删除（rc.2 宿主没有消费者）；需要覆盖代码字体的外部样式请使用 `--dsw-font-mono` 或 `--ds-font-family-code`。

## 实现

- **单一字体清单**：`src/shared/fonts.ts` 的 `FONT_SPECS` 同时驱动宿主白名单/路由、`@font-face` 生成与测试，文件名、MIME、格式、字重、CJK 标记只在清单中维护。
- **宿主半边**：`apply` 立即创建字体服务并异步预热八个 Buffer（并发读盘，正在进行的 Promise 复用，失败不永久缓存）；`/dsh-theme` 前缀路由沿用默认 required 认证，只回答清单内的 `GET`/`HEAD`。响应带 `ETag`（内容 SHA-256）并根据 `If-None-Match`（含 `*` 与弱校验）返回 `304`；常规响应为 `content-type` + `content-length` + `private, max-age=86400` + `nosniff`，304 不带 `content-length`。路径越界、未知文件、编码/点段路径 404，其他方法 405。
- **浏览器半边**：`immediately` 注入 `<html data-dsh-theme>`、字体 `<style>` 与预加载链接；订阅 `configForms` 的 `dsh-theme` 表单并监听 `body.style` 的字体变量变化，实时重建字体栈与样式。配置卡注册到 `plugins.bundle.config`（key 为包名 `@lynn123411/dsh-theme`），通过 `whileServed` 跟随宿主命名空间，卸载时撤销样式、链接、监听与 slot 注册。
- **样式约束**：八个 `@font-face` 的五个 Noto 面用 `unicode-range` 限定在子集实际覆盖的 8 个 CJK 与全角标点区段；中文衬线 `400 500` / `600 900`、中文无衬线 `400` / `500` / `600 900` 使用原生字重，不使用 `-webkit-text-stroke`。CSS 地址为文档相对路径 `dsh-theme/fonts/<文件>`，兼容带路径前缀的反向代理。
- **宿主 DOM 契约**：助手回复取 `[data-chat-flow-kind='assistant-step']` 内的 `.markdown` / CSS Modules `_markdown` 节点；首页大标题取 `[data-phase='hero']` 内的 `.titleGroup` / `_titleGroup`；输入框取 `[data-composer-input]`。rc.2 的 CSS Modules 生成 `[hash]_[local]` 类名，测试用该形态的 DOM 夹具验证命中。

## 模型体验

无。

## 限制

- 三个 Anthropic 字体只有 Regular 400，英文粗体与斜体由浏览器合成；代码里的中文用 Noto Sans SC（1em 全角），与 Anthropic Mono 拉丁字符（0.6em）混排时不保证按整数列对齐；上游 `AnthropicMonoWeb.ttf` 缺少 `├ ┤ ┬ ┴ ┼` 制表符，目录树字符会部分回退到系统等宽字体。
- 五份 Noto 子集各覆盖 8439 个码位（8230 个汉字与 209 个中文标点/全角符号）；未收录的繁体异体字与生僻字回退到用户通用族、宿主默认列表和浏览器字形回退。中文引号、破折号、省略号与间隔号沿用 Anthropic 西文标点字形。
- 侧栏终端不在覆盖范围：xterm 从主题的 `terminalFontFamily` 设置读取字体，CSS 令牌到不了它；插件不写这个持久化设置，避免停用后遗留改动。
- 选择器依赖宿主 DOM 钩子与 CSS Modules 类名形态；自动测试只验证 rc.2 最小 DOM 夹具，没有浏览器截图基线，宿主 DOM 大改时仍需在真实 Web 页面复核。配置卡提供整组角色开关，不能单独替换某一字重或调整字体文件顺序。
- 预加载会增加首屏下载；默认只预载已启用角色的三个 Anthropic TTF，五个 Noto WOFF2 仍按 `unicode-range` 与字重按需下载。关闭预加载可减少首屏带宽。
- 与 `dsh-claude-style` 并存时，后者字体栈本就把 Anthropic 家族名排在最前，会直接命中本插件携带的字体。
- Anthropic 字体是专有字体。上游根 LICENSE 明确这些字体仅供个人使用、npm 包不携带这些文件；本包按维护者的分发决定随包携带，公开再分发前需要取得权利人授权。详见[第三方说明](docs/THIRD_PARTY_NOTICES.md)。

## 验证

```sh
cd plugins/dsh-theme && pnpm check
```

`pnpm check` 先类型检查，再构建并运行宿主烟测（异步预热、复用缓存、失败重试、ETag/304、路由白名单与守卫、配置 schema/策略）、样式与字体栈单测（通用族拆分、重复主族删除、角色开关与 preload 组合、旧别名不存在）、基于 jsdom 的 rc.2 DOM 夹具与配置卡交互烟测（slot/命名空间注册、预加载链接增删、开关与失败重试、外观字体变量变更），以及八个字体文件的 SFNT/WOFF2 表与 `cmap` 自检（与单一清单和 CJK 范围双向对齐）。

自动化不启动真实浏览器。在 Web 页面人工复核暖白开关、深色模式以及插件详情页的配置卡与实时样张；关闭/恢复各角色；去掉 `preload` 后 `<head>` 中预加载链接消失；在「外观」保存 `Inter, sans-serif` 后确认回复中拉丁用 Inter、中文仍走 Noto 衬线且通用族兜底在最后；停用插件后样式、预加载与路由均消失并恢复宿主字体。

## 上游

- 字体文件取自 [dsh-claude-style](https://github.com/Nwflower/dsh-claude-style) 的 `packages/assets/src/fonts/anthropic/`，原样复制，未做子集裁剪或字重改动：`AnthropicSerifWebText.ttf`、`AnthropicSansWebText.ttf`、`AnthropicMonoWeb.ttf`。
- 中文衬线字体 `NotoSerifSC-Medium.woff2` 与 `NotoSerifSC-Bold.woff2` 从官方 [noto-cjk](https://github.com/notofonts/noto-cjk) 的 `Serif/SubsetOTF/SC/NotoSerifSC-Medium.otf` 与 `NotoSerifSC-Bold.otf` 用 fontTools 去 hint 子集化并编码为 WOFF2，保留 8439 个码位（GB2312 与 Unicode Unihan `kTGH`《通用规范汉字表》并集 8230 汉字 + 209 中文标点与全角符号），按 SIL Open Font License 1.1 随包分发，许可全文见 `assets/fonts/LICENSE-NotoSerifSC.txt`。
- 中文无衬线字体 `NotoSansSC-Regular.woff2`、`NotoSansSC-Medium.woff2` 与 `NotoSansSC-Bold.woff2` 从官方 noto-cjk 的 `Sans/SubsetOTF/SC/NotoSansSC-Regular.otf`、`NotoSansSC-Medium.otf` 与 `NotoSansSC-Bold.otf` 用同样方式子集化并编码为 WOFF2，按 SIL Open Font License 1.1 随包分发，许可全文见 `assets/fonts/LICENSE-NotoSansSC.txt`。
- 字体版权归 Anthropic；本包的 MIT 许可只覆盖代码、文档与图标。授权与再分发范围见 [第三方说明](docs/THIRD_PARTY_NOTICES.md)。
