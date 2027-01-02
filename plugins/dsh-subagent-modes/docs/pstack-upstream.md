# 更新随包 PStack 技能

本插件带一份 DSH 原生改写的 pstack 技能副本（`skills/pstack`）。它不是生成产物：文件就是实际运行的版本，更新时由 agent 对照上游手工移植。

## 何时更新

- `engines.dsh` 或本插件依赖的 DSH API 基线发生变化；
- 用户要求更新 pstack；
- `corepack pnpm pstack:upstream-check` 报告上游有新提交或 DSH 版本漂移。

## 步骤

1. 读取 `UPSTREAM.json`，记录当前上游仓库、路径、commit、版本和 DSH 基线。
2. 运行 `corepack pnpm pstack:upstream-check`。需要跳过网络时加 `--offline`。脚本只报告，不修改文件。
3. 取上游（默认 `https://github.com/cursor/plugins.git` 的 `pstack` 路径）新版本，放到 `tmp/`，与当前固定 commit 做 diff。不要把上游文件直接写进共享技能目录。
4. 逐项移植到 `skills/pstack`，同时保持以下 DSH 约定：
   - 工具：`pstack_subagent(role, seat?, type?, readonly?, reasoning_effort?, description, prompt)`、`pstack_interrupt`、`ask_user_question`、`todo_write`、`grep`/`glob` 等 DSH 名称；
   - PStack 不依赖 PTC：DSH 标准模式（直接工具调用）与 PTC 都要能使用 `pstack_subagent`；技能文本不要假设 `run_code` 或 `tools` 对象；
   - 角色 ID 固定为 `feature-refactoring`、`bug-fix`、`perf-issue`、`hillclimb`、`judgment-prose`、`arena-runners`、`arena-cross-judge-pool`、`swarm-workers`、`interrogate-reviewers`；多席位必须传 `seat`；
   - 模型由 PStack 配置页/角色表决定，默认 `inherit-parent`；删除 Cursor slug 默认值和任何 `pstack-models.md`/`.mdc` 读写；
   - 技能保持 `disable-model-invocation: true`，用户 `/name` 触发；跨技能用 `read <skill-root>/<name>/SKILL.md`；
   - 保留 pstack 的原则、流程、playbook 和资源文件；删除 `setup-pstack` 及其引用、验证技能推荐；
   - Cursor 专有能力按 DSH 替代或写 `Skipped in DeepSeek Harness: ...`，不伪造能力。
5. 如上游新增/删除技能，同步目录数量与 `UPSTREAM.json` 的 `adaptedSkills`、`removedSkills`。
6. 更新 `UPSTREAM.json` 的上游 commit/版本、导入日期、DSH 基线。
7. 运行 `corepack pnpm check`，并在真实 DSH Web 会话中验证至少一条 PStack 技能与 `pstack_subagent` 委派（PTC 与 DSH 标准模式各验证一次）；检查没有写入共享技能目录。

## 不做什么

- 不维护生成脚本、覆盖锁或构建期改写；
- 不自动修改技能，不把上游更新直接提交；
- 不修改 `~/.agents/skills`、`~/.claude`、`~/.codex` 等非 DSH 目录；
- 不把 `setup-pstack` 或共享角色文件加回来。
