# @lynn123411/dsh-claude-fonts

随包携带 Anthropic 的三套字体，把 DSH Web 界面换成 Claude 的字体分工：对话回复与大标题用衬线体，界面按钮、标签和输入用无衬线体，代码用等宽体。

| 角色 | 字体 | 生效位置 |
| --- | --- | --- |
| 衬线 | Anthropic Serif Web Text | 助手的对话回复、首页大标题 |
| 无衬线 | Anthropic Sans Web Text | 界面控件、标签、输入框与用户消息 |
| 等宽 | Anthropic Mono Web | 代码块与行内代码 |

## 概述

三个 TTF 随包发布，装好插件即生效，不要求本机安装字体。插件只替换字体，不改字号、行高、配色和布局；关闭插件后样式表与字体路由一起撤掉，页面回到宿主默认字体。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-claude-fonts
```

装完在插件页确认「Claude 字体」已启用；停用或卸载后页面回到宿主字体。字体随包分发，没有额外的投放目录。

## 配置

没有配置面。

## 实现

- **宿主半边**：`ctx.webServer` 注册 `/dsh-claude-fonts` 前缀路由，白名单只回答 `assets/fonts/` 里的三个 TTF；支持 `GET` 与 `HEAD`，`content-type` 为 `font/ttf`，缓存一天。文件名不存在或带路径的请求一律 404，其他方法 405。
- **浏览器半边**：在 `immediately` 阶段注入一张 `<style>`，声明三个 `@font-face`，并把 `--dsw-font-family`、`--ds-font-family-code` 指向 Sans 与 Mono。CSS 用文档相对地址 `dsh-claude-fonts/fonts/<文件>`，带路径前缀的反向代理也能命中。
- **对话回复**：助手步骤（`data-chat-flow-kind="assistant-step"`）里的 `_markdown` 容器及其 `h1`–`h6`、`table` 改为 Serif。容器内的代码仍走 `--ds-font-family-code`，工具条按钮使用自己的 UI 字体令牌，不受影响。
- **首页大标题**：`data-phase="hero"` 内的 `_titleGroup` 改为 Serif。

## 模型体验

无。

## 限制

- 三个字体都是拉丁字母与符号子集，没有 CJK 字形；中文按栈回退到 PingFang SC 等无衬线族，因此中文正文和中文大标题不会变成宋体，只有拉丁字母与数字换成 Anthropic 字体。
- 字体只带 Regular 400，粗体由浏览器合成，笔画会比原生粗体略粗。
- 启用期间覆盖宿主设置里的文本字体与代码字体；停用后这两项设置重新生效。
- 选择器依赖宿主的 `data-chat-flow-kind`、`data-phase`，以及 CSS Module 生成的 `_markdown`、`_titleGroup` 类名后缀；宿主升级改名时需要同步。
- 与 `dsh-claude-style` 并存时，后者的字体栈本来就把 Anthropic 家族名排在最前，会直接命中本插件携带的字体。
- Anthropic 字体是专有字体。按用户要求随包分发；翻新发布范围前先确认授权。

## 验证

```sh
cd plugins/dsh-claude-fonts && pnpm check
```

`check` 链依次验证：源码类型；宿主路由只提供白名单内的三个文件，三种文件的字节、`content-type`、缓存头、`HEAD`、404 与 405 都对；浏览器半边注册三条 `@font-face`、三个角色选择器，并在卸载时删掉样式表；字体文件是带 Anthropic 名称记录的 TrueType；`lib/` 不入 git。

实装验收在已连接的 Web 页面看三处：助手回复与其中的 `h1` 是衬线体，代码块是等宽体，首页「探索未至之境」大标题与输入框分别是衬线体和无衬线体。

## 上游

- 字体文件取自 [dsh-claude-style](https://github.com/Nwflower/dsh-claude-style) 的 `packages/assets/src/fonts/anthropic/`，原样复制，未做子集裁剪或字重改动：`AnthropicSerifWebText.ttf`、`AnthropicSansWebText.ttf`、`AnthropicMonoWeb.ttf`。
- 字体版权归 Anthropic；本包的 MIT 许可只覆盖代码、文档与图标。授权与再分发范围见 [第三方说明](docs/THIRD_PARTY_NOTICES.md)。
