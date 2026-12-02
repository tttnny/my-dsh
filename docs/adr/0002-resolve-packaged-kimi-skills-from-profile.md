# 从 profile 解析 KimiCU 随包技能路径

macOS 应用包和 Windows 独立运行时各有技能目录。每个平台使用自己的技能 provider，只扫描对应目录，默认 provider 继续扫描项目与用户目录。bundle patch 中的 `!!js` 以 profile 目录为解析基准，因此先从该目录解析插件的包清单，再构造随包技能的绝对路径。本地链接安装和 registry 安装都走这条路径。

[Loader 行的解析基准](../rules/presets.md#行名解析)
