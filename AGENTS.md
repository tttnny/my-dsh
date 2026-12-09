# AGENTS.md

`my-dsh` 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的插件和 preset 合集。开发从[插件规则](docs/rules/plugins.md)开始。

**规则最小化**。规则只记录本仓必须明示的决策、权限边界和验收判据。能由创造模式自带工具、`dsh-doc` 或源码与配置查证的内容，按任务查询。需要引导查询时只留入口。

## 硬约束

- **发布听令，发完即止**。`npm publish`、`npm deprecate` 和 `git push` 只在用户下令后执行。发布完成条件见[发版与退役](docs/rules/release.md#发完即止)。
- **开发副本用 `link:`**。`web` 是本仓唯一开发 profile，见[开发副本](docs/rules/dev-copy.md)。
- **仓库检查集中在 `scripts/check/`**。Git 钩子和 CI 共用检查入口，根入口保持零依赖，依赖安装留在包目录。见[提交闸门与 CI](docs/rules/plugins.md#提交闸门)。
- **状态只登记一处**。包版本以各包清单为准，功能域以根 `README.md` 为准，preset 排序查[台账](docs/rules/presets.md#order-台账)。
- **按读者写文档**。根与各包的 `README.md` 面向用户，规则和技能面向 agent。

## 文档地图

| 这一步在做什么 | 文档 |
| --- | --- |
| 发布、产物门禁或退役 | [发版与退役](docs/rules/release.md) |
| 改 `presets/` | [Preset 规则](docs/rules/presets.md) |
| 改根 README 的骨架或插件表 | [根 README 规则](docs/rules/to-readme.md) |
| 找仓库检查命令或修改检查范围 | [仓库级 check 与 CI](docs/rules/plugins.md#仓库级-check-与-ci) |
| 找或改其他仓库工具 | [工具索引](tools/README.md) |
| DSH 升版、插件兼容性校验或更新 preset 抄本 | [内核升版](docs/rules/kernel-upgrade.md) |
| 处理 issue、wayfinder 或 triage label | [Issue 规则](docs/agents/issue-tracker.md)、[标签表](docs/agents/triage-labels.md) |
| 查领域术语或设计决策 | [术语表](GLOSSARY.md)、[领域文档规则](docs/agents/domain.md) |
| 修用户报告的桌面端缺陷（含桌面交互验收） | [桌面验收](docs/rules/desktop-verification.md) |
