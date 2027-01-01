# 运行、取证与发布

## 运行与升级

- 运行版版本号用 `cordis_inspect`（`platform: 'host'`, `provider: 'Runtime'`, `method: 'getVersion'`）；源码位置和 checkout 相对目标 tag 的提交数用 `node tools/dsh-env.mjs`。
- 预设服务缺失但当前会话有该能力时，先查 Agent Preset 隔离服务：`ctx.get('agentPresets')?.serviceFor(agent, 'compaction') ?? ctx.get('compaction')`（签名 `serviceFor(agent: { ctx }, name)`）。
- 升级先定精确起止版本：声明的 `engines` 范围只是下界（宿主匹配带 `includePrerelease: true`，旧预发布下界也能接受更高预发布版），不能据它推断实际旧版。升级区间目录取 `(旧版, 目标版]`（含目标自身目录 `v<目标>`）。
  - 已发布目标 tag（含预发布 tag）的 `docs/upgrade-guide/v<T>/` 实际收录随 `T` 交付的变更；npm 安装版索引 `docs/upgrade-guide/README.md` 表头与 `upgrading.md` rule 4 写的“从 vT 到下一版、不含目标目录”与实测 tag 树不符，按它排除目标目录会漏掉整版指南。npm 安装版按索引读区间各节 `guide.zh.md`，源码 tag 树无索引、按目录直读。
  - 有源码 checkout 时用 `git diff --name-only --diff-filter=A <旧tag> <新tag> -- docs/upgrade-guide` 列出全部新增 `guide.zh.md`（含误落低版本目录的条目）并逐篇阅读，再抽查指南所述代码提交已进目标 tag（`git merge-base --is-ancestor`）。
  - 仅当源码 checkout 超前其版本 tag 时，超出的指南才按 `upgrading.md` rule 5 对照目标代码核实。`node tools/dsh-env.mjs` 的“源码指南”行比较的是运行版 tag 到源码 HEAD 的增量，不是旧版到目标版的升级区间。相邻指南冲突时以目标代码签名为准，并用 `scripts/check/retired-api-contract.mjs` 固化。
  - 基线对齐用 `node tools/dsh-baseline.mjs`（`^` 有界区间指向目标版，`--help` 看模式）；宿主离线快照用 `node tools/export-host-snapshot.mjs --from-source <源码树> --tag <目标tag> --from-tag <旧tag>` 先写 `--out tmp/...` 核对 guides 字段，再 `--write` 并带同参数 `--check`（`--from-tag` 默认等于目标 tag，漏传会把新增指南数算成 0）。
  - 宿主 `packages/client` 的 DOM/CSS 有变更时，逐项核对插件里的 `data-*` 与 `class*='_'` 选择器；`dsh-theme` 的气泡 fixture 在 `plugins/dsh-theme/scripts/test-stylesheet.mjs`。

| 现象 | 优先检查 |
|---|---|
| 第一步才发现压力超过阈值 | `agent/pre-step` 的待提交消息、当前窗口和预设策略 |
| 重启或分叉后消息不同 | `session.readEvents`、`deriveEventMessage`、`isOwnSeq` 与插件 KV 索引，核实 `session/flush` |
| 报告与主请求相互影响 | `llm/stream` 的 `purpose`，按开始时间和耗时区分重叠请求 |
| 网关单笔读数归零 | 用户授权范围内对照网关账单与上游逐次生成计量 |

## 宿主 UI 入口

改到聊天区或侧栏时，先看目标版本的源码，不按旧 DOM 猜选择器：

| 插件接触点 | 宿主源码（DSH checkout） |
|---|---|
| 用户/引导消息气泡 | `packages/client/ui-primitives/src/client/UserMessageBubble.tsx`、`UserMessageBubble.module.css` |
| 聊天流与消息行 | `packages/client/ui-chat/src/client/chat/` |
| 模型选择器 | `packages/client/ui-model-selection/src/client/` |
| 侧栏与工作区 | `packages/client/ui-sidebar/src/client/` |

## 验证

从可复现的失败开始；先让旧行为或反例触发失败。固定母会话、模型、推理等级、输入和版本，隔离测试分支，记录服务端重试和后台调用。查询和夹具写入仓库测试或工具；大体积原始输出只留在根目录 `tmp/`。

## 发布

核对授权和范围后运行 `node tools/publish-plan.mjs`（`--help` 看输出模式）。推送后核对目标提交的 `check` 和本次正式 `publish` 运行；成功即报告包、版本和运行链接并结束。失败按已上传、失败和未尝试的包区分；回执不明时先核实原上传结果再决定重试。
