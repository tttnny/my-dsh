# Agent preset（`presets/<preset-id>/`）

## 目录与包名

目录名等于 `config.id`，npm 包名为 `@lynn123411/dsh-preset-<id>`。`dsh.bundle.patch` 指向本目录的 `<id>.patch.yml`。内核兼容范围记在 `engines.dsh`，取值见[版本与依赖](./plugins.md#版本与依赖)。

## preset README

标题用 `# <id> — <显示名>`，简介后只设「功能」「特性」「安装」三节。详细组成、官方差异和验证记录放同目录的 `DETAILS.md`，在 README 链接该文件并纳入 npm 的 `files`。见[范例](../../presets/plugin-upgrade-cordis/README.md)。

## YAML 与 Loader 校验

改 Loader patch 后须在装有 DSH 的机器上分别验证组合解析和真装载。CI 跳过依赖本机内核的检查。见[工具索引](../../tools/README.md)。

## 行名解析

随包代码用包的 `exports` 子路径。随包技能路径见 [ADR 0002](../adr/0002-resolve-packaged-kimi-skills-from-profile.md)。解析规则按 `dsh-doc` 查目标版。消费另一包的浏览器入口时，按[客户端接线](./client-wiring.md#工具行没落成-root-entry)核对该包的 bundle 层。

## 安装与启用

按[开发副本](./dev-copy.md#建立与校验)安装。改完声明先[重组](./dev-copy.md#生效时机)，再在新会话验证。

## 验证

每个 preset 配包级 `check`。随包第三方内容另配 `upstream-lock.json`，以提交和目录哈希固定来源，离线查完整性、在线查漂移。见 [plugin-upgrade-cordis](../../presets/plugin-upgrade-cordis/)。

## 抄本基线

官方抄本与运行内核里的官方 preset 比对。在 [preset-copies.json](../../tools/lib/preset-copies.json) 登记来源和保留的差异。自写 preset 登记 `official: null` 及原因。重抄按该 preset 的 `UPSTREAM.md` 操作，复查归一差异。抄本漂移可能静默发生，本地须比对，CI 缺内核时会跳过。

## order 台账

| preset | order |
| --- | --- |
| plugin-upgrade-cordis | 6 |

自有 preset 排在官方 preset 之后。新增时从运行中 DSH 的官方 preset 和本表取已占用最大值 +1。新增、删除或调整自有 preset 的 order 时，同步本表与对应 `<id>.patch.yml`，由 `assert-ledger.mjs` 校验。
