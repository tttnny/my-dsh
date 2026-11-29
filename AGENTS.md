# AGENTS.md

`my-dsh` 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的插件和 preset 合集。创造模式下开发、验证或排查插件，从[插件规则](docs/rules/plugins.md)开始。

## 硬约束

- **发布听令，发完即止**。`npm publish` 和 `git push` 只在用户下令后执行。发布方式与停止条件见[发版与退役](docs/rules/release.md#发完即止)。
- **开发副本用 `link:`**。`web` profile 中的自有包指向本仓库目录，见[开发副本](docs/rules/dev-copy.md)。
- **验证在包目录执行**。按改动包的 `scripts` 验证，提交前按[提交闸门](docs/rules/plugins.md#提交闸门)预检标题。仓库根不放 `package.json` 和 `node_modules`，仓库级脚本放 `tools/`，零仓库级依赖。
- **状态只登记一处**。版本号归各包 `package.json`，功能域清单归根 `README.md`，preset order 分配归[preset 台账](docs/rules/presets.md#order-台账)。其他规则文档引用对应来源，改动时同步删掉过期路径、命令和结论。
- **按读者写文档**。根与各包的 `README.md` 面向用户，规则和技能面向 agent。

## 文档地图

| 这一步在做什么 | 文档 |
| --- | --- |
| 发布、产物门禁或退役 | [发版与退役](docs/rules/release.md) |
| 改 `presets/` | [Preset 规则](docs/rules/presets.md) |
| 改根 README 的骨架或插件表 | [根 README 规则](docs/rules/to-readme.md) |
| 找或改仓库级脚本 | [工具索引](tools/README.md) |
| 查运行版本、宿主契约、官方门禁或迁移差异 | [内核升版](docs/rules/kernel-upgrade.md) |
| 处理 issue、wayfinder 或 triage label | [Issue 规则](docs/agents/issue-tracker.md)、[标签表](docs/agents/triage-labels.md) |
| 查领域术语或设计决策 | [术语表](GLOSSARY.md)、[领域文档规则](docs/agents/domain.md) |
