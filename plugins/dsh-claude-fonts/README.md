# @lynn123411/dsh-claude-fonts

随包携带 Anthropic 的三套字体和 Noto Serif SC / Noto Sans SC 中文补字，把整个 DSH Web 界面换成 Claude 的字体分工：对话回复与大标题用衬线体，界面按钮、标签和输入用无衬线体，代码用等宽体。

| 角色 | 字体 | 生效位置 |
| --- | --- | --- |
| 衬线 | Anthropic Serif Web Text | 助手的对话回复、首页大标题、设置页与插件页的 `h1`–`h4` 标题 |
| 衬线中文 | Noto Serif SC | 与 Anthropic Serif 同一组，补齐中文与中文标点 |
| 无衬线 | Anthropic Sans Web Text | 界面控件、标签、输入框与用户消息 |
| 无衬线中文 | Noto Sans SC | 与 Anthropic Sans 同一组，补齐界面、输入和代码里的中文 |
| 等宽 | Anthropic Mono Web | 代码块、行内代码、插件页与市场里的代码标签 |

## 概述

三个 Anthropic TTF 和两个 Noto WOFF2 随包发布，装好插件即生效，不要求本机安装字体。插件只替换字体，不改字号、行高、配色和布局；关闭插件后样式表与字体路由一起撤掉，页面回到宿主默认字体。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-claude-fonts
```

装完在插件页确认「Claude 字体」已启用；停用或卸载后页面回到宿主字体。字体随包分发，没有额外的投放目录。

## 配置

没有配置面。

## 实现

- **宿主半边**：`ctx.webServer` 注册 `/dsh-claude-fonts` 前缀路由，白名单只回答 `assets/fonts/` 里的五个字体文件；支持 `GET` 与 `HEAD`，TTF 回 `font/ttf`、WOFF2 回 `font/woff2`，缓存一天。文件名不存在或带路径的请求一律 404，其他方法 405。
- **浏览器半边**：在 `immediately` 阶段给 `<html>` 打上 `data-dsh-claude-fonts` 标记并注入一张 `<style>`，声明五个 `@font-face`，把 `--dsw-font-family` 指向 Sans，把 `--ds-font-family-code`、`--dsw-font-mono` 指向 Mono。CSS 用文档相对地址 `dsh-claude-fonts/fonts/<文件>`，带路径前缀的反向代理也能命中。
- **页面标题**：`html[data-dsh-claude-fonts] body :is(h1, h2, h3, h4)` 改为 Serif，覆盖设置页的 `h2`/`h3`、插件页的 `h3` 详情标题与 `h4` 分组标题；会话头部的 `_crumbCurrent` 和设置弹窗的 `_navTitle` 也改为 Serif。宿主用类名给这些标题设的字号、字重和行高都保留。
- **中文补字**：Serif 栈依次是 Anthropic Serif、Noto Serif SC、Noto Serif CJK SC、Source Han Serif SC、Songti SC、STSong、SimSun、`serif`；Sans 栈在 Anthropic Sans 之后接 Noto Sans SC；Mono 栈在拉丁等宽字体之后接 Noto Sans SC。拉丁字母先命中 Anthropic 字体，中文与中文标点落到随包的 Noto 字体。
- **对话回复**：助手步骤（`data-chat-flow-kind="assistant-step"`）里的 `_markdown` 容器及其 `h1`–`h6`、`table` 改为 Serif。容器内的代码仍走 `--ds-font-family-code`，工具条按钮使用自己的 UI 字体令牌，不受影响。
- **首页大标题**：`data-phase="hero"` 内的 `_titleGroup` 改为 Serif。

## 模型体验

无。

## 限制

- 三个 Anthropic 字体没有 CJK 字形，中文由 Noto Serif SC（衬线）和 Noto Sans SC（无衬线与等宽）补齐；两者各覆盖 7333 个常用简体汉字、常用标点与全角符号。扩展区汉字、繁体字和生僻字回退到 Songti SC / PingFang SC 等系统字体。
- 五个字体都只带 Regular 400，粗体由浏览器合成，笔画会比原生粗体略粗；Noto Serif SC 的 2.2 MB 与 Noto Sans SC 的 1.65 MB WOFF2 只在页面出现中文时下载。
- 启用期间覆盖宿主设置里的文本字体与代码字体；停用后这两项设置重新生效。
- 对话衬线依赖宿主的 `data-chat-flow-kind`、`data-phase`，以及 CSS Module 生成的 `_markdown`、`_titleGroup` 类名后缀；页面标题按 `h1`–`h4` 标签匹配；代码标签依赖 `--dsw-font-mono` 令牌。宿主升级改名或改令牌时需要同步。
- 与 `dsh-claude-style` 并存时，后者的字体栈本来就把 Anthropic 家族名排在最前，会直接命中本插件携带的字体。
- Anthropic 字体是专有字体。按用户要求随包分发；翻新发布范围前先确认授权。

## 验证

```sh
cd plugins/dsh-claude-fonts && pnpm check
```

`check` 链依次验证：源码类型；宿主路由只提供白名单内的五个文件，五个文件的字节、`content-type`、缓存头、`HEAD`、404 与 405 都对；浏览器半边注册五条 `@font-face`、角色与标题选择器，并在卸载时删掉样式表；三个 Anthropic 文件是带名称记录的 TrueType，两个 Noto 文件是 WOFF2；`lib/` 不入 git。

实装验收在已连接的 Web 页面看六处：助手回复与其中的 `h1` 是衬线体；首页「探索未至之境」大标题、设置弹窗标题、会话头部标题是衬线体；设置页「通用设置」`h2` 与分组 `h3`、插件页 `h3`/`h4` 是衬线体；对话代码块与插件页代码标签是等宽体；输入框与侧栏是无衬线体；界面里的中文由 Noto Sans SC 渲染。

## 上游

- 字体文件取自 [dsh-claude-style](https://github.com/Nwflower/dsh-claude-style) 的 `packages/assets/src/fonts/anthropic/`，原样复制，未做子集裁剪或字重改动：`AnthropicSerifWebText.ttf`、`AnthropicSansWebText.ttf`、`AnthropicMonoWeb.ttf`。
- 中文衬线字体 `NotoSerifSC-Regular.woff2` 从官方 [noto-cjk](https://github.com/notofonts/noto-cjk) 的 `Serif/SubsetOTF/SC/NotoSerifSC-Regular.otf` 用 fontTools 子集化，保留 7946 个常用简体汉字、标点与全角符号的码位，按 SIL Open Font License 1.1 随包分发，许可全文见 `assets/fonts/LICENSE-NotoSerifSC.txt`。
- 中文无衬线字体 `NotoSansSC-Regular.woff2` 从官方 noto-cjk 的 `Sans/SubsetOTF/SC/NotoSansSC-Regular.otf` 用同样方式子集化，按 SIL Open Font License 1.1 随包分发，许可全文见 `assets/fonts/LICENSE-NotoSansSC.txt`。
- 字体版权归 Anthropic；本包的 MIT 许可只覆盖代码、文档与图标。授权与再分发范围见 [第三方说明](docs/THIRD_PARTY_NOTICES.md)。
