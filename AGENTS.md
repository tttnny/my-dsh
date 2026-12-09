# AGENTS.md

`my-dsh` 是 DeepSeek Harness（DSH）插件与 preset 合集。

## 自动化检查无法覆盖的硬约束

- **发布听令，发完即止**：`npm publish`、`npm deprecate` 与 `git push` 仅在用户明确下令后执行。
- **开发副本只连 `web` profile**：`web` 是唯一开发 profile，使用 `link:` 本地开发副本；其他 profile 按发布版管理。
- **测试不依赖本机环境**：单测用可注入的探测或替身覆盖平台分支；新增或翻转断言时用反例或旧行为证实断言会失败。
- **校验入口**：仓库与包级约束由 `npm run check`、包内 `pnpm check` 及 `.githooks` 强制执行（新建插件可用 `node tools/new-plugin.mjs`；git 工作树缺依赖先跑 `node tools/worktree-links.mjs`）。
- **桌面端渲染刷新**：修改桌面端渲染后需用户刷新窗口确认时，先征询用户。
