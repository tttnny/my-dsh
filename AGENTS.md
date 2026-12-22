# my-dsh 工作约定

Node 24 + pnpm 的 DSH 插件仓库。改完跑 `npm run check`；只改单包时在该包跑 `corepack pnpm check`。可断言的约定接检查或测试，不写成新说明。

- 排查、升级或发布前读[运行、取证与发布](./docs/subsystem/agent-work.md)；审查性能、缓存或费用结论时读[证据规则](./CODING_STANDARDS.md)。
- 配置页用[共享组件](./tools/ui/config-page.tsx)和[控件检查](./scripts/check/config-controls.test.mjs)、[布局检查](./scripts/check/config-layout.test.mjs)；slot 和 `pluginNavigation.openItem` 的契约以已安装的 `@deepseek-ai/dsh-client-ui-plugin-manager` 类型为准。
- `git push`、`npm publish`、`npm deprecate` 只在用户明确授权后执行。正式上传以 CI 成功为结束，不轮询 npm 或市场。
- Web 交互在目标实例验证；需要用户刷新桌面窗口时先征询。验证 dsh web 用 ego-browser；页面操作返回 Not allowed 时先 `await task.newPage()` 再导航，仍失败就停下说明，不直连 Chrome CDP。
