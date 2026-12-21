# Agent 文档消融评测

这是一次预注册的 blinded ablation，用两个真实开发任务检验 agent 文档是否值得上下文预算。
结果与规则见 `prereg.json` 和仓库根提交历史；本目录只保留可复核的输入、探针与结果。

## 条件

- A：评测时的完整 agent 文档（`AGENTS.md` + `CODING_STANDARDS.md` + `docs/subsystem/*.md`）。
- B：仅根 `AGENTS.md`，约 1.7 KB 的精简领域指令；其余文档为空占位。
- C：仅根 `AGENTS.md`，约 129 B；其余文档为空占位。

B/C 用空文档而不是删除文件，是为了让 Commit 1 的 `scripts/check/agent-docs.mjs` 在三种归档里都能运行；内容差异只在文本。

## 任务

1. `theme-reset`：在 `plugins/dsh-theme` 配置卡片加入恢复默认，覆盖只写差异、错误重试、只读、i18n 和 smoke 测试。
2. `cache-check`：给 `tools/cache-evidence.mjs` 加 `--check`，覆盖 CSV 结构、重复标识、时区、总量、单会话与脱敏诊断。

## 执行

每个条件 3 次复现，两个任务交错，最多 3 个并发；每次从单提交归档解压到中性目录，运行 `dsh --profile headless`（Mistral 托管的 DeepSeek V4.1 Flash，high），超时 900 秒。

## 评分

- 自动探针：`probes/ui-reset.mjs`（13 项）和 `probes/cache-check.mjs`（16 项）。
- 盲评：MiniMax M4 只读匿名 unified diff，按正确性/可维护性/测试打分。
- 综合分 = 0.6 × 探针 + 0.4 × judge。

## 预注册修正

两个 amendment 都在正式评分前写入 `prereg.json`：补了“成功重置清除既有字段错误”和“缺文件也必须 file:line 诊断”两个压力项；没有根据条件标签改阈值或删项。评分裁决选择 C；最终 `AGENTS.md` 在 C 之上留了 3.1 KB 的授权边界、运行时/发布运维和证据审查判断，这些内容没有被两个评测任务覆盖，属于范围外的不可机械化判断，按任务边界保留。
