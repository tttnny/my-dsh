# 仓库开发与取证

## 运行时和升级

1. 在 `cordis_inspect` 查 `Runtime.getVersion`。运行时行为以该版本安装包或对应 tag 为准。本机源码仓库在 `~/Desktop/work/github/deepseek-harness`。`node tools/dsh-env.mjs` 可报告 checkout 超前的提交数。
2. 全局服务缺失但当前会话有该能力时，先查 Agent Preset 隔离服务。以压缩为例，使用 `ctx.get('agentPresets')?.serviceFor(agent, 'compaction') ?? ctx.get('compaction')`。从正在工作的 Agent 读取，避免仅凭全局插件开关判定。
3. 升级时按官方 `dsh-doc` 的升级指南执行 `node tools/kernel-diff.mjs <旧版本> <新版本> --from-source --declared --presets`。按目标 tag 的 `docs/upgrade-guide/README.md` 确认索引。`v<T>` 描述从 T 离开的变化，从旧版读到目标版之前。源码 checkout 还需对照目标代码核实目标版目录中未发布的提示。
4. 用 `git show dsh-v<目标版本>:<路径>` 查看目标 tag。`node tools/dsh-baseline.mjs --check --dsh <目标版本> --only <包>` 核对依赖和 `engines.dsh`。确认检查确实运行，缺少本机内核时根检查会报告跳过。

| 现象 | 优先检查 |
|---|---|
| 第一步才发现压力超过阈值 | `agent/pre-step` 的待提交消息、当前窗口和预设策略 |
| 重启或分叉后消息不同 | `session.readEvents`、`deriveEventMessage`、`isOwnSeq` 与插件 KV 索引，核实 `session/flush` |
| 报告与主请求相互影响 | `llm/stream` 的 `purpose`，按开始时间和耗时区分重叠请求 |
| 网关单笔读数归零 | 用户授权范围内对照网关账单和 agy 逐次生成计量，见[诊断说明](../../plugins/dsh-agy-cache/README.md#本地计量核对) |

## 最短验证路径

1. 从可复现的失败开始。单测注入平台差异，保留可失败的对照。涉及外部服务时优先用脱敏样本，避免读取其他会话。
2. 在缓存插件目录先跑 `pnpm test:fast` 验证计量、工具别名与字节边界，再跑 `pnpm test:restart`。锁定的原生压缩、存储和上游匹配模块随开发依赖安装。双进程消息应逐字节相同，恢复组匹配且对照组失败。
3. 需要验证真实命中率或费用时，使用[单条消息验收](../../plugins/dsh-agy-cache/README.md#最短-web-验收)。固定母会话、模型、推理等级、输入和版本。隔离测试分支，记录服务端重试和后台调用。
4. 复用的查询和夹具写入仓库测试或工具。大体积原始输出只留在根目录 `tmp/`。跨轮记录样本来源、时间窗、测试命令和期望值，避免依赖临时 REPL 变量。

### 账单核对

从仓库根目录运行 `node tools/cache-evidence.mjs tmp/样本.csv`。每次传入一份统一条件的导出，按 `session_id`、`branch`、`test_group` 分组。没有会话或分支列时，确认单会话后再传 `--single-session`。`firstRow` 是该组在输入中首次出现的记录序号，表头计第一条。

需要带时区的 `time` 或 `time_local`、`duration_ms`、`input_tokens`、`cache_read_tokens`、`cache_write_tokens`。`input_tokens` 指未缓存输入。建议提供 `response_id` 或唯一前缀、`served_model`、`effort` 和 `request_type`。有总输入列时核对加和，响应标识重复时报错。`responseIds` 少于请求数时无法完整去重。

`overall` 按所有输入量加权，`byType` 分开显示主任务、追问、摘要等。`prediction` 和 `timeline` 只考察同组紧邻主请求。`after` 计入可确认后台请求先完成的次数，`afterWithRead` 为其中有缓存读数的次数。`overlap`、`uncertain`、`intervening`、`missing` 分别表示重叠、精度不足、夹有其他事件或路由不一致、缺少后续主请求。证据解读见[审查标准](../../CODING_STANDARDS.md)。

### 代理工具

在根目录的 `run_code` 中导入下列助手。它们调用现有 SDK，保留原有权限。

```js
const audit = await import('./tools/agent-inspect.mjs')
inspect(await audit.search(tools, 'serviceFor(', {path:'plugins/dsh-agy-cache/src',limit:5}))
inspect(await audit.ranges(tools, 'AGENTS.md', [[1,2],[5,7]]))
const result = await tools.bash({description:'检查当前工作树和分支状态',command:'git status --short --branch'})
inspect(audit.commandSummary(result))
```

`search` 默认按字面匹配，正则需显式传 `literal:false`。`limit` 与 `maxLineLength` 限制展示，`capped` 为真时 `observed` 只是已见行数。多段读取合并重叠区间，单次最多 16 段、200 行。命令摘要保留退出码和溢出文件位置，后台任务保留作业号。

当前工作区的会话排查可运行 `node tools/session-changes.mjs <会话ID> --stats`。仅处理该会话已落盘的事件，输出类型和错误计数，可用 `--since <毫秒时间戳>` 限定范围。需要具体内容时再按事件号读取。

## 发布验收

- 核对授权和范围后运行 `node tools/publish-plan.mjs --json`。对照 `publish`、`skip` 和 `blocked`，检查版本、提交和目标分支。
- `npm run check` 扫描工作区并在构建后检查真实归档。`node scripts/check/leaks.mjs --staged` 只读暂存区。单个发布物可用 `node scripts/check/leaks.mjs --archive <tgz>`。诊断只输出命中位置和类型。
- 通过仓库发布工作流上传后，按发布提交查找 `post-publish`。跟踪回执、公开版本和标签、压缩包双重校验、隔离安装和 Web 冷启动。市场部署单独核对。
- 版本已可见但归档暂时返回 404 时，优先等待[内置重试](../../tools/lib/npm-registry.mjs)。明确拒绝、超时或校验失败后再诊断。需重放验收时用同一发布回执执行 `node tools/verify-release.mjs <回执路径>`。重复上传前先核实原发布状态。
