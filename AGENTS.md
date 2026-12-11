# AGENTS.md

`my-dsh` 是 DeepSeek Harness（DSH）插件与 preset 合集。

## 工作约定

- **DSH 源码**：查阅 DSH 实现时，本机源码仓库位于 `/Users/tny/Desktop/work/github/deepseek-harness`。排查当前运行实例时，先确认运行版本，再核对对应版本的源码。
- **发布听令，发完即止**：`npm publish`、`npm deprecate` 与 `git push` 仅在用户明确下令后执行。
- **开发副本只连 `web` profile**：`web` 是唯一开发 profile，使用 `link:` 本地开发副本；其他 profile 按发布版管理。
- **DSH 升级**：先用 `cordis_inspect` 的 `Runtime.getVersion` 确认运行版本，再核对该版本的升级指南和源码。用 `node tools/dsh-baseline.mjs --check --dsh <目标版本> --only <包>` 核对受影响包的依赖和 `engines.dsh`。
- **测试不依赖本机环境**：单测用可注入的探测或替身覆盖平台分支；新增或翻转断言时用反例或旧行为证实断言会失败。
- 改插件配置页或绘制详情图时，先读[界面与取材原则](./docs/subsystem/plugin-pages.md)。
- **校验入口**：运行 `npm run check` 或针对性执行包内 `pnpm check`。改 Web 插件渲染或交互时，在目标 Web 实例上验证受影响的交互。新建插件可用 `node tools/new-plugin.mjs`。Git 工作树缺依赖时先跑 `node tools/worktree-links.mjs`。
- **桌面端渲染刷新**：修改桌面端渲染后需用户刷新窗口确认时，先征询用户。
