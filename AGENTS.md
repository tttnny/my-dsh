# AGENTS.md

`my-dsh` 是 DeepSeek Harness（DSH）插件与 preset 合集。

## 工作约定

- **规则先落成检查**：能用断言表达的约定优先写进 `npm run check` 的检查或包内测试；这里只留无法确定性检查的流程。

- **DSH 源码**：查阅 DSH 实现时，本机源码仓库位于 `/Users/tny/Desktop/work/github/deepseek-harness`。排查当前运行实例时，先确认运行版本，再以该版本 tag（`git show dsh-v<版本>:<路径>`）或已安装内核的源码为准；checkout 的 HEAD 可能已领先该 tag；`node tools/dsh-env.mjs` 会打印 HEAD 相对该版本 tag 的领先提交数。
- **发布听令，发完即止**：`npm publish`、`npm deprecate` 与 `git push` 仅在用户明确下令后执行。
- **开发副本只连 `web` profile**：`web` 是唯一开发 profile，使用 `link:` 本地开发副本；其他 profile 按发布版管理。
- **DSH 升级**：用 `cordis_inspect` 的 `Runtime.getVersion` 确认目标版本，用 `node tools/kernel-diff.mjs <旧版本> <新版本> --from-source --declared --presets` 找声明包的真实源码差异。按 `dsh-doc/references/upgrading.md` 读指南：`upgrade-guide/v<T>/` 是「从 vT 离开」的改动，已发布目标从旧版本逐版读到不含目标版本；源码 checkout 还要把目标版本目录里尚未发布的指南按目标代码核实。指南只认目标 tag 里的 `docs/upgrade-guide`（`git show dsh-v<目标版本>:docs/upgrade-guide/README.md` 的索引）；`node tools/dsh-env.mjs` 的「源码指南」会列出 HEAD 比 tag 多出的 post-tag 目录，那些不是本次的指南。`npm run check` 会自动跑 `dsh-baseline --check` 核对依赖和 `engines.dsh`（也可用 `--dsh <目标版本> --only <包>` 单独跑）。
- **测试不依赖本机环境**：单测用可注入的探测或替身覆盖平台分支；新增或翻转断言时用反例或旧行为证实断言会失败。
- 改插件配置页或绘制详情图时，先读[界面与取材原则](./docs/subsystem/plugin-pages.md)。
- **校验入口**：运行 `npm run check` 或针对性执行包内 `pnpm check`。改 Web 插件渲染或交互时，在目标 Web 实例上验证受影响的交互。新建插件可用 `node tools/new-plugin.mjs`。Git 工作树缺依赖时先跑 `node tools/worktree-links.mjs`。
- **桌面端渲染刷新**：修改桌面端渲染后需用户刷新窗口确认时，先征询用户。
