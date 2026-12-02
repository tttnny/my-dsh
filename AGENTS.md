# AGENTS.md

`my-dsh` 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的插件和 preset 合集。创造模式下开发、验证或排查插件，从[插件规则](docs/rules/plugins.md)开始。

## 硬约束

- **发布听令，发完即止**。`npm publish` 和 `git push` 只在用户下令后执行。发布方式与停止条件见[发版与退役](docs/rules/release.md#发完即止)。
- **开发副本用 `link:`**。`web` profile 中的自有包指向本仓库目录，见[开发副本](docs/rules/dev-copy.md)。
- **仓库检查集中在 `scripts/check/`**。根 `package.json` 提供本地与 CI 入口，Git 钩子调用同一入口。依赖安装和包级检查在各包目录执行，根入口零依赖。改检查或提交前，见[提交闸门与 CI](docs/rules/plugins.md#提交闸门)。
- **状态只登记一处**。版本号归各包 `package.json`，功能域清单归根 `README.md`，preset order 分配归[preset 台账](docs/rules/presets.md#order-台账)。其他规则文档引用对应来源，改动时同步删掉过期路径、命令和结论。
- **按读者写文档**。根与各包的 `README.md` 面向用户，规则和技能面向 agent。

## 文档地图

| 这一步在做什么 | 文档 |
| --- | --- |
| 发布、产物门禁或退役 | [发版与退役](docs/rules/release.md) |
| 改 `presets/` | [Preset 规则](docs/rules/presets.md) |
| 改根 README 的骨架或插件表 | [根 README 规则](docs/rules/to-readme.md) |
| 找仓库检查命令或修改检查范围 | [仓库级 check 与 CI](docs/rules/plugins.md#仓库级-check-与-ci) |
| 找或改其他仓库工具 | [工具索引](tools/README.md) |
| 查运行版本、宿主契约、官方门禁或迁移差异 | [内核升版](docs/rules/kernel-upgrade.md) |
| 处理 issue、wayfinder 或 triage label | [Issue 规则](docs/agents/issue-tracker.md)、[标签表](docs/agents/triage-labels.md) |
| 查领域术语或设计决策 | [术语表](GLOSSARY.md)、[领域文档规则](docs/agents/domain.md) |
