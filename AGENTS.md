# my-dsh 工作约定

Node 24 + pnpm 的 DSH 插件仓库。改完跑 `npm run check`；只改单包时在该包跑 `corepack pnpm check`。代理里看全量结果可用 `npm run check:json` 只看摘要。可断言的约定接检查或测试，不写成新说明。

- 排查、升级或发布前读[运行、取证与发布](./docs/subsystem/agent-work.md)；审查性能、缓存或费用结论时读[证据规则](./CODING_STANDARDS.md)。
- 插件升级审查先读[插件产品决策](./docs/plugin-decisions.md)：用户已确认保留的设计不要重复建议删除或替换；提出建议时按[插件审查建议](./docs/subsystem/plugin-review.md)列出证据、影响与取舍。
- 配置页控件与共享组件遵循 `config-controls` 检查；跳转插件配置用 `pluginNavigation.openBundle(packageName)`（直达详情「设置」tab；`openItem` 仅开官方内置设置项），slot 与导航类型以 `@deepseek-ai/dsh-client-ui-plugin-manager/client` 导出为准。
- 详情 `meta.detail` 只写一行 640×360 SVG 预览图引用，不在 detail 重复维护 README 正文；不适合做 SVG 的包不建 `docs/`、省略所有 `meta.detail`（宿主「概述」tab 自动回退 README）。检查见 `scripts/check/assert-detail.mjs`。
- `git push`、`npm publish`、`npm deprecate` 只在用户明确授权后执行。正式上传以 CI 成功为结束，不轮询 npm 或市场。
- Web 交互在目标实例验证（`dsh web` 用 ego-browser）；需用户刷新桌面窗口先征询。返回 `Not allowed` 先快照核实页面与来源，再视情况用 `task.newPage()` 开自有页重试一次，仍失败即停下说明；不直连外部 Chrome CDP 端口。
