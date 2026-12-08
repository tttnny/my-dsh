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

三个 Anthropic TTF 和五个 Noto WOFF2（衬线 Medium 500 + Bold 700、无衬线 Regular 400 + Medium 500 + Bold 700）随包发布，装好插件即生效，不要求本机安装字体。插件只替换字体，不改字号、行高、配色和布局；关闭插件后样式表与字体路由一起撤掉，页面回到宿主默认字体。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-claude-fonts
```

装完在插件页确认「Claude 字体」已启用；停用或卸载后页面回到宿主字体。字体随包分发，没有额外的投放目录。

## 配置

没有配置面。

## 实现

- **宿主半边**：`ctx.webServer` 注册 `/dsh-claude-fonts` 前缀路由，沿用默认的 required 认证，白名单只回答 `assets/fonts/` 里的八个字体文件；支持 `GET` 与 `HEAD`，TTF 回 `font/ttf`、WOFF2 回 `font/woff2`，响应标为 `private, max-age=86400`。文件名不存在、带点段或编码的路径一律 404，其他方法 405。
- **浏览器半边**：在 `immediately` 阶段给 `<html>` 打上 `data-dsh-claude-fonts` 标记并注入一张 `<style>`，声明八个 `@font-face`，把 `--dsw-font-family` 指向 Sans，把 `--ds-font-family-code`、`--dsw-font-mono`、`--dsh-font-mono` 指向 Mono。五个 Noto 面用 `unicode-range` 精确限定在子集实际包含的 8 个 CJK 与全角标点区段（`U+3000-303F`、`U+3400-4DBF`、`U+4E00-9FFF`、`U+FE10-FE1F`、`U+FE30-FE4F`、`U+FF01-FF60`、`U+FFE0-FFE6`、`U+20000-2CEAF`），拉丁字符仍走 Anthropic 字体。CSS 用文档相对地址 `dsh-claude-fonts/fonts/<文件>`，带路径前缀的反向代理也能命中。
- **中文字重**：中文衬线正文与 500 级标题使用原生 `NotoSerifSC-Medium`（映射 `font-weight: 400 500`），与视觉灰度略厚的 Anthropic Serif 保持平衡；`600`–`900` 粗体与标题使用原生 `NotoSerifSC-Bold`。中文无衬线常规正文使用 `NotoSansSC-Regular`（`400`），卡片标题、按钮、标签栏等宿主 `--dsw-font-*-strong-*`（`500`）使用原生 `NotoSansSC-Medium`（`500`），更重粗体使用原生 `NotoSansSC-Bold`（`600 900`）。不再使用 `-webkit-text-stroke` 模拟加粗，避免影响小字、KaTeX 公式及叠加合成粗体。
- **页面标题**：`html[data-dsh-claude-fonts] body :is(h1, h2, h3, h4)` 改为 Serif，覆盖设置页的 `h2`/`h3`、插件页的 `h3` 详情标题与 `h4` 分组标题；同时把对话流中非助手节点（如用户消息、过程卡片）内的 `h1`–`h4` 保持为 Sans；会话头部的 `_crumbCurrent` 和设置弹窗的 `_navTitle` 也改为 Serif。宿主用类名给这些标题设的字号、字重和行高都保留。
- **中文补字**：Serif 栈依次是 Anthropic Serif、Noto Serif SC、Noto Serif CJK SC、Source Han Serif SC、Songti SC、STSong、SimSun、`serif`；Sans 栈在 Anthropic Sans 之后接 Noto Sans SC；Mono 栈在拉丁等宽字体之后接 Noto Sans SC。拉丁字母先命中 Anthropic 字体，中文与中文标点落到随包的 Noto 字体。
- **对话回复**：助手步骤（`data-chat-flow-kind="assistant-step"`）里的 `_markdown` 容器及其 `h1`–`h6`、`table`、`th`、`td` 改为 Serif。容器内的代码仍走 `--ds-font-family-code`，工具条按钮使用自己的 UI 字体令牌，不受影响。
- **输入与队列**：`input`、`textarea`、`select`、`[contenteditable]` 以及队列条目的计数/预览统一为 Sans，覆盖宿主把 `Inter` 排在 UI 令牌之前的写法。
- **首页大标题**：`data-phase="hero"` 内的 `_titleGroup` 改为 Serif。

## 模型体验

无。

## 限制

- 三个 Anthropic 字体没有 CJK 字形，中文由 Noto Serif SC（衬线）和 Noto Sans SC（无衬线与等宽）补齐；五份 Noto 子集各覆盖 8439 个码位，含 8230 个汉字（完整覆盖 GB2312 全部 6763 字与《通用规范汉字表》全部 8105 字，包括其中的 77 个扩展 A 与 196 个扩展 B–E 汉字）以及 209 个中文标点与全角符号。未收录的繁体异体字与生僻字回退到 Songti SC / PingFang SC 等系统字体。
- 三个 Anthropic 字体仍只带 Regular 400，英文粗体与斜体由浏览器合成；中文衬线（Medium 500 / Bold 700）与中文无衬线（Regular 400 / Medium 500 / Bold 700）均走原生字重，无需描边。五份 Noto WOFF2 体积分别为 1.74 MB、1.80 MB、1.30 MB、1.31 MB、1.33 MB，按字重和 `unicode-range` 按需下载。
- 中文引号 `“”‘’`、破折号 `—`、省略号 `…` 与间隔号 `·` 在 Anthropic 字体中已有字形且不在 `unicode-range` 中，混排时沿用 Anthropic 西文标点字形。
- 代码里的中文用 Noto Sans SC（1em 全角），Anthropic Mono 的拉丁字符为 0.6em，混排时中文字符不保证按整数个拉丁列对齐；此外上游 `AnthropicMonoWeb.ttf` 缺少 `├ ┤ ┬ ┴ ┼` 制表符，目录树字符会部分回退到系统等宽字体。
- 启用期间覆盖宿主设置里的文本字体与代码字体；停用后这两项设置重新生效。
- 侧栏终端不在覆盖范围：xterm 从主题的 `terminalFontFamily` 设置读取字体，CSS 令牌到不了它；插件不写这个持久化设置，避免停用后遗留改动。
- 对话衬线依赖宿主的 `data-chat-flow-kind`、`data-phase`，以及 CSS Module 生成的 `_markdown`、`_titleGroup` 类名后缀；页面标题按 `h1`–`h4` 标签匹配；代码标签依赖 `--dsw-font-mono` / `--dsh-font-mono` 令牌。宿主升级改名或改令牌时需要同步。
- 与 `dsh-claude-style` 并存时，后者的字体栈本来就把 Anthropic 家族名排在最前，会直接命中本插件携带的字体。
- Anthropic 字体是专有字体。上游根 LICENSE 明确写着这些字体仅供个人使用、npm 包不携带这些文件；本包按维护者的分发决定随包携带，公开再分发前需要取得权利人授权。详见[第三方说明](docs/THIRD_PARTY_NOTICES.md)。

## 验证

```sh
cd plugins/dsh-claude-fonts && pnpm check
```

`check` 链依次验证：源码类型；用 `@deepseek-ai/cordis-plugin-include` 解析 `cordis.patch.yml` 并合入样例表，确认只有一条根装配行；宿主路由默认 required、只提供白名单内的八个文件，八个文件的字节、`content-type`、`private` 缓存头、`HEAD`、404（含旧文件名与点段路径）与 405 都对，并确认路由 disposer 可注销；浏览器半边在拒绝未声明服务读取的替身下注册八条 `@font-face`（含五条 CJK `unicode-range` 与 `400` / `400 500` / `500` / `600 900` 字重映射）、角色与标题选择器且不含 `-webkit-text-stroke`，确认正文规则真的带 `font-family`，卸载时删掉样式表与 `<html>` 标记；二进制字体自检解析全部八个文件的 SFNT / WOFF2 表，校验 `OS/2.usWeightClass`、`name` 家族/子家族名、`cmap` 覆盖（Anthropic ASCII 完整，五份 Noto 码位一致、包含 GB2312 与通用规范汉字表抽检字、无 ASCII/假名残留、与 `CJK_UNICODE_RANGES` 双向完全对齐）；`lib/` 不入 git。

实装验收在已连接的 Web 页面看六处：助手回复及其中的 `h1`、表格 `th`/`td` 是衬线体，且正文与粗体/标题分别命中 Noto Serif SC Medium 与 Bold；首页「探索未至之境」大标题、设置弹窗标题、会话头部标题是衬线体；设置页「通用设置」`h2` 与分组 `h3`、插件页 `h3`/`h4` 是衬线体，用户消息内的标题保持无衬线；对话代码块与插件页代码标签是等宽体；输入框、队列计数与侧栏是无衬线体；界面里的中文常规、强调用字（`500`）与加粗分别由 Noto Sans SC Regular、Medium 与 Bold 渲染。

## 上游

- 字体文件取自 [dsh-claude-style](https://github.com/Nwflower/dsh-claude-style) 的 `packages/assets/src/fonts/anthropic/`，原样复制，未做子集裁剪或字重改动：`AnthropicSerifWebText.ttf`、`AnthropicSansWebText.ttf`、`AnthropicMonoWeb.ttf`。
- 中文衬线字体 `NotoSerifSC-Medium.woff2` 与 `NotoSerifSC-Bold.woff2` 从官方 [noto-cjk](https://github.com/notofonts/noto-cjk) 的 `Serif/SubsetOTF/SC/NotoSerifSC-Medium.otf` 与 `NotoSerifSC-Bold.otf` 用 fontTools 去 hint 子集化并编码为 WOFF2，保留 8439 个码位（GB2312 与 Unicode Unihan `kTGH`《通用规范汉字表》并集 8230 汉字 + 209 中文标点与全角符号），按 SIL Open Font License 1.1 随包分发，许可全文见 `assets/fonts/LICENSE-NotoSerifSC.txt`。
- 中文无衬线字体 `NotoSansSC-Regular.woff2`、`NotoSansSC-Medium.woff2` 与 `NotoSansSC-Bold.woff2` 从官方 noto-cjk 的 `Sans/SubsetOTF/SC/NotoSansSC-Regular.otf`、`NotoSansSC-Medium.otf` 与 `NotoSansSC-Bold.otf` 用同样方式子集化并编码为 WOFF2，按 SIL Open Font License 1.1 随包分发，许可全文见 `assets/fonts/LICENSE-NotoSansSC.txt`。
- 字体版权归 Anthropic；本包的 MIT 许可只覆盖代码、文档与图标。授权与再分发范围见 [第三方说明](docs/THIRD_PARTY_NOTICES.md)。
