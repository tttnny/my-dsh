# my-dsh 工作约定

- 可断言的约定优先接入 `npm run check` 或包内测试。审查性能、缓存或可靠性结论时读[证据规则](./CODING_STANDARDS.md)。
- 排查 DSH 先用 `Runtime.getVersion` 确认运行版。查预设服务、源码或升级时读[运行时导航](./docs/subsystem/agent-work.md#运行时和升级)。
- 开发副本仅以 `link:` 接入 `web`，其他 profile 使用发布版。新建插件用 `node tools/new-plugin.mjs`，工作树缺依赖时先跑 `node tools/worktree-links.mjs`。
- 改插件配置页或绘制详情图前读[界面与取材原则](./docs/subsystem/plugin-pages.md)。Web 交互在目标实例验证，需要用户刷新桌面窗口时先征询。
- 测试先让旧行为或反例触发失败。离线重放、长会话取证和工具输出过长时读[验证与取证](./docs/subsystem/agent-work.md#最短验证路径)。包内运行 `pnpm check`，跨包或基础设施变动运行 `npm run check`。
- `git push`、`npm publish`、`npm deprecate` 只在用户明确授权后执行。发包按[发布验收](./docs/subsystem/agent-work.md#发布验收)执行，正式上传 CI 成功即结束，不轮询 npm 或跟踪市场部署。
- 验证 dsh web 的效果时使用 ego-browser
- ego-browser 的页面操作返回 Not allowed 时，先 await task.newPage()，在新 Page 上导航；仍失败就停下说明，不直连 Chrome CDP。

# 参考
- deepseek-harness源码在 /Users/tny/Desktop/work/github/deepseek-harness
