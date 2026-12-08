# 第三方说明

## Anthropic 字体

- 文件：`assets/fonts/AnthropicSerifWebText.ttf`、`assets/fonts/AnthropicSansWebText.ttf`、`assets/fonts/AnthropicMonoWeb.ttf`
- 来源：`dsh-claude-style` 仓库的 `packages/assets/src/fonts/anthropic/`，原样复制，未做子集裁剪或字重改动。
- 版权归 Anthropic 所有；上游未随文件提供独立许可文本。本包按维护者的分发决定随包携带，使用与再分发前请自行确认授权。
- 上游根 LICENSE 明确：字体“for personal use only”“all rights remain with Anthropic”“The npm package does not ship these files.”。本包与他们不同，确实把字体放进了 npm 归档；公开再分发前需要取得权利人授权。

## Noto Serif SC

- 文件：`assets/fonts/NotoSerifSC-Medium.woff2`、`assets/fonts/NotoSerifSC-Bold.woff2`
- 来源：官方 [noto-cjk](https://github.com/notofonts/noto-cjk) 的 `Serif/SubsetOTF/SC/NotoSerifSC-Medium.otf` 与 `NotoSerifSC-Bold.otf`，用 fontTools 去 hint 子集化到 8439 个码位（GB2312 与 Unicode Unihan `kTGH`《通用规范汉字表》并集 8230 汉字 + 209 中文标点与全角符号）并编码为 WOFF2。
- 版权归 Adobe / Google 所有，按 SIL Open Font License 1.1 分发；许可全文见 `assets/fonts/LICENSE-NotoSerifSC.txt`。

## Noto Sans SC

- 文件：`assets/fonts/NotoSansSC-Regular.woff2`、`assets/fonts/NotoSansSC-Medium.woff2`、`assets/fonts/NotoSansSC-Bold.woff2`
- 来源：官方 [noto-cjk](https://github.com/notofonts/noto-cjk) 的 `Sans/SubsetOTF/SC/NotoSansSC-Regular.otf`、`NotoSansSC-Medium.otf` 与 `NotoSansSC-Bold.otf`，用 fontTools 去 hint 子集化到同样的 8439 个码位并编码为 WOFF2。
- 版权归 Adobe / Google 所有，按 SIL Open Font License 1.1 分发；许可全文见 `assets/fonts/LICENSE-NotoSansSC.txt`。
