# dsh-subagent-modes 维护约定

- PStack 技能是随包维护的 DSH 原生副本，源目录是 `skills/pstack`。上游来源、固定版本与 DSH 基线记录在 `UPSTREAM.json`。
- PStack 是会话级子代理模式，不绑定 DSH agent preset：PTC 与标准模式（非 PTC）都要能使用 `pstack_subagent`；PStack 的提示段、工具和技能 provider 只注册在选中 PStack 的 agent 上，不全局注册，不污染非 PStack 会话。
- 当 `engines.dsh` 或本插件依赖的 DSH API 基线变化，或用户要求更新 pstack 时：先运行 `corepack pnpm pstack:upstream-check` 查看上游与 DSH 版本提示，再按 [`docs/pstack-upstream.md`](docs/pstack-upstream.md) 对照上游 diff，手工移植到 DSH 原生技能，更新 `UPSTREAM.json`，最后运行 `corepack pnpm check`。
- 更新技能时保留用户手动 `/name` 触发、`disable-model-invocation: true`、跨技能 `read <skill-root>/<name>/SKILL.md`、角色表/席位语义和 DSH 工具映射；不要把技能改成模型可调用，不要恢复 `setup-pstack` 或 `~/.agents/pstack-models.md`。
- 不修改 `~/.agents/skills`、`~/.claude`、`~/.codex` 等共享目录。PStack 技能只从本包注册。
- 检查脚本只报告上游与 DSH 版本漂移，不自动改写技能；离线检查不依赖网络。
