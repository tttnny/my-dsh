# 运行、取证与发布

## 运行与升级

- 运行版版本号用 `cordis_inspect`（`platform: 'host'`, `provider: 'Runtime'`, `method: 'getVersion'`）；源码位置和 checkout 超前提交数用 `node tools/dsh-env.mjs`。
- 预设服务缺失但当前会话有该能力时，先查 Agent Preset 隔离服务：`ctx.get('agentPresets')?.serviceFor(agent, 'compaction') ?? ctx.get('compaction')`。
- 升级先定精确起止版本（不能拿 `engines.dsh` 下界当旧版）：npm 安装版按目标包内 `docs/upgrade-guide/README.md` 索引读起止区间内的 `guide.zh.md`，源码 tag 树没有该索引，直接扫各条目 `guide.zh.md` 的 `description`。因 rc.4 分支切点，`v0.3.0-rc.2/`、`v0.3.0-rc.3/` 目录下有晚入库指南（含破坏性变更），除按区间读外必须用 `git diff --name-only --diff-filter=A <旧tag> <新tag> -- docs/upgrade-guide` 补查落在低版本目录的新增条目；post-tag 指南按官方 rule 5 对照目标代码核实是否已包含，不一概跳过。基线对齐用 `node tools/dsh-baseline.mjs`（`engines.dsh` 为 `^` 有界区间，`--help` 看模式）。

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
