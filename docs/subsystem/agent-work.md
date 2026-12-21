# 运行、取证与发布

## 运行与升级

- 运行版用 `Runtime.getVersion`；源码位置和 checkout 超前提交数用 `node tools/dsh-env.mjs`。
- 预设服务缺失但当前会话有该能力时，先查 Agent Preset 隔离服务：`ctx.get('agentPresets')?.serviceFor(agent, 'compaction') ?? ctx.get('compaction')`。
- 升级从旧版读到目标 tag 之前，按目标 tag 的 `docs/upgrade-guide/` 索引；源码 checkout 还要核对目标代码中尚未发布的提示。基线检查用 `node tools/dsh-baseline.mjs`（`--help` 看模式）。

| 现象 | 优先检查 |
|---|---|
| 第一步才发现压力超过阈值 | `agent/pre-step` 的待提交消息、当前窗口和预设策略 |
| 重启或分叉后消息不同 | `session.readEvents`、`deriveEventMessage`、`isOwnSeq` 与插件 KV 索引，核实 `session/flush` |
| 报告与主请求相互影响 | `llm/stream` 的 `purpose`，按开始时间和耗时区分重叠请求 |
| 网关单笔读数归零 | 用户授权范围内对照网关账单与上游逐次生成计量 |

## 验证

从可复现的失败开始；先让旧行为或反例触发失败。固定母会话、模型、推理等级、输入和版本，隔离测试分支，记录服务端重试和后台调用。查询和夹具写入仓库测试或工具；大体积原始输出只留在根目录 `tmp/`。

## 发布

核对授权和范围后运行 `node tools/publish-plan.mjs`（`--help` 看输出模式）。推送后核对目标提交的 `check` 和本次正式 `publish` 运行；成功即报告包、版本和运行链接并结束。失败按已上传、失败和未尝试的包区分；回执不明时先核实原上传结果再决定重试。
