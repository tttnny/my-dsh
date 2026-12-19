# @lynn123411/dsh-agy-cache

## 概述

独立 DSH Host Bundle，只匹配提供方 `magpie` 和模型标识 `agy-tui/<模型名>`。适用于 Gemini 4 Neon、Carbon 和 Hydrogen。路由组和其他提供方的同名模型都跳过。

插件围绕 agy-tui 的两条真实缓存与续接路径工作：回合内的工具交接（`parked`）与回合间的历史续接（`carriedOn`）。目标是在不破坏原生语义、不写入额外磁盘索引的前提下，消除导致前缀失效与重复冷读的根因。

## 安装与开关

使用 `dsh plugin --profile web add @lynn123411/dsh-agy-cache` 安装。启用后选择 Magpie 的 agy-tui 模型即可。切换到其他模型系列或关闭本插件即可停止优化。无需改动 DSH 内核、网关或模型配置。

本地开发时，在包目录执行 `pnpm install --frozen-lockfile` 和 `pnpm build`，再从 DSH 插件页添加本地目录。开发副本仅用于 `web` profile。可在「插件 → 已安装插件 → agy-tui 缓存优化」查看和开关。

## 配置

默认配置适用于 web profile。可在插件的 `config` 中单独调整。

| 配置 | 默认值 | 范围 | 作用 |
|---|---:|---:|---|
| `cacheCompaction` | true | true / false | 自动摘要时继承主会话推理档位，并补齐已发送的活跃尾部以直接命中现有热缓存（兼容旧键 `resumeCompaction`） |
| `preflightCompaction` | true | true / false | 新一轮大输入预计跨越阈值时，在工具链启动前按原生策略在完整回合边界提前压缩 |
| `continueReports` | true | true / false | 在独立的 `timeline-report` 会话内将后续报告按真实问答与增量摘要续接，复用报告会话缓存 |
| `reportBytes` | 20000 | 0–120000 | 定期报告超过该字节数时改发结构化高信噪比摘要（替换编码系统提示词并剥离系统提醒），后续仅追发 ≤10KB 增量摘要；设 0 关闭摘要 |
| `sessionAffinity` | true | true / false | 当请求未显式携带网关会话头时，为主请求与压缩注入稳定的 `X-Magpie-Session`，避免多会话与子代理共享空作用域 |
| `toolChars` | 8192 | 2048–8192 | 每个工具结果的文字上限（含回查提示），同时自动不超过当前预设 `toolResultPruner` 的阈值与 10,240 UTF-8 字节 |
| `groupScreenshots` | true | true / false | 同批同尺寸工具截图排版，保留每张图的像素尺寸 |
| `recentToolImages` | 0 | 0–100 | 0 只用内核原生超限恢复。正数才启用额外批量卸载，保留最新一批和至少指定数量的近期工具图 |
| `referenceBytes` | 128000 | 0–160000 | 超大结构化资料的请求预览字节预算。0 关闭，预算不足时传原文 |

## 实现

`agent/pre-step` 在默认压力检查前写入成对的 `compaction/prune` 和 `tool/result` 事件，把新工具结果约束在原生裁剪阈值和 10,240 字节以内，避免高压力时事后改写旧历史导致整段缓存失效。`llm/stream` 与 `llm-pi-ai/request-headers` 处理会话隔离、摘要热命中、报告增量续接、超大资料记忆化预览与零读补全。插件不保存磁盘 KV 索引、不向压缩后的对话永久注入伪造摘录前缀、不关闭自动摘要、不重启网关。

### 会话隔离与工具交接保护

模型发起工具调用后，agy-tui 会保留等待结果的进程（`parked`），并在回合结束后按作用域与消息前缀保存会话快照（`kept`）。

- 仅对 `magpie` 提供方的 `agy-tui/<模型名>` 生效。`sessionAffinity` 开启且请求未显式设置 `X-Magpie-Session` / `X-Magpie-Conversation` 时，为主请求与 `compaction` 注入同一份由 `sessionId` 派生的稳定 `X-Magpie-Session`，使多标签页与子代理彻底隔离。
- 所有非 `compaction` 的后台 `purpose`（如 `timeline-report`、`session-title`、`auto-review`）一律隔离到独立派生的 `X-Magpie-Session` 并清除继承的 `X-Magpie-Conversation`，无法抢占主线程的等待进程或污染主线程快照。
- 同一会话正把工具结果交给主线程时，携带同一批结果的后台请求会等待主请求返回首个有效内容后再发出。后台取消不影响主线程；主请求在接管前失败时跳过本次等待中的后台请求。

### 自动摘要热命中与干净续跑

- DSH 原生自动摘要只发送待压缩区间且不带主会话的 `reasoningEffort`，会导致 agy-tui 跳过现有热缓存并冷读整段旧历史。
- `cacheCompaction` 开启且摘要与主会话同路由时，插件会继承主会话的 `reasoningEffort`、`maxTokens` 与工具表，并对所有 `agy-tui` 请求的工具 schema 参数对象键按字母序规范化（避免主请求与压缩请求因 `max_completion_tokens` 跨越网关 65,536 上限是否重编码导致 `fitOf` 键序失配）；同时按消息结构与内容（兼容运行时无 `id` 的 `assistant`/`tool`/`system` 消息）对齐实时会话表面，补回尚未压缩的已发送尾部并裁掉尚未发送的尾部 `user` 消息，并在压缩指令前声明保留尾部边界，使摘要请求稳定匹配回合边界的 `kept` 快照或回合中段的 `parked` 进程。
- 若模型在带工具的摘要请求中误发 `tool-calls`、返回空文本，或因补齐尾部触发 `CONTEXT_WINDOW_EXCEEDED`，插件会自动回退到无工具的原待压缩区间重试。
- 摘要提交后，主请求直接发送 DSH 原生 `[system, summary, retainedTail]`，不携带任何伪造历史摘录，也无需跨进程 KV 索引即可保持跨重启前缀一致；首次发送该新前缀会写入新缓存，后续回合再沿该前缀续接。

### 定期报告紧凑摘要与增量续接

- agy-tui 在回合中段仅持有一个绑定主工具表的 `parked` 子进程，无工具的 `timeline-report` 无法共享主线程缓存，且 15 分钟活跃编码增量极易超过 180KB `INPUT_BUDGET`。
- 当主快照超过 `reportBytes`（默认 20,000 UTF-8 字节）时，插件用精简报告系统提示词替代编码工具 SDK 提示词，剥离 `<system-reminder>` 样板，保留用户诉求、时间线任务更新、助手结论、工具调用意图与精简结果（优先保留最新进展与报错），把首份报告压缩到约 20KB 以内。
- `continueReports` 开启时，同一会话在独立的 `dsh-timeline-*` 会话内将后续报告的新增进展压成 ≤10KB 增量摘要，追加到上次真实问答之后，使其低于 180KB `INPUT_BUDGET`、满足 `carriedOn` 续接条件。
- 汇总子报告（单消息）与格式修复重试原样透传；主会话压缩、超最大链长（8）或触发 `CONTEXT_WINDOW_EXCEEDED` 时自动重置为新一份 ≤`reportBytes` 的干净摘要；设 `reportBytes: 0` 可关闭摘要。

## 模型体验

- **工具输出**。在下一步准备时，处理上一步刚追加的超出字符上限或 10,240 UTF-8 字节上限的工具结果（含超限大报错；未超限的普通输出与常规报错原样保留）。字符上限取 `toolChars` 与当前预设 `toolResultPruner.thresholdChars` 的较小值，按约七比三双指针截取首尾，不拆开 Unicode 码点，非文本块按原顺序保留。原文留在会话事件中，模型可按提示中的 `session_event_read({seq})` 按需回查。
- **截图**。同一成功工具结果中相邻、同尺寸、能在 2048 像素边长和附件预算内排下的截图，并发读取后按阅读顺序组合，每组最多 6 张。不缩放、不重排，不处理用户上传图，原始图仍可从对应工具事件读取。
- **超大资料**。agy-tui 续接路径对单轮新增文本设有 180,000 UTF-8 字节上限。对可回查的单文本用户消息，代码围栏内或问题之后独立 JSON 超过该上限时，发送首尾预览与原始事件号并按 `(session, messageId, text, limit)` 记忆化缓存，避免后续每步重复解析和扫描。普通长文、无法定位或预算不足时保留全文；需要全量直传可设 `referenceBytes: 0`。
- **提前摘要**。`preflightCompaction` 独立工作，不再受 `referenceBytes` 门控。在首步历史已超过保留区、新纯文本输入预计不低于 4096 token 且合计越界时，在完整回合边界提前调用原生区域摘要，避免工具链中途被迫压缩。
- **统计**。当 pi-ai 用量明确给出总数且输入、输出与写入合计已占全部时，补回被省略的 `cacheReadTokens: 0`；未知值保持原样。

## 限制

预览可能省略中间细节，模型需要用提示中的 `session_event_read` 定位原文并选取片段。原消息仍参与 DSH 的上下文压力计算。压缩提交后新前缀的首次主请求、网关重启、服务端缓存过期或上游账号切换仍可能造成单次冷读。工具预览与已卸载记录随会话持久化；关闭插件后不再生成新预览，已落盘记录保留。

建议按时间筛选 `magpie usage --csv --provider agy-tui today` 中 `agent=dsh` 且 `requested_model` 以 `agy-tui/` 开头的记录，以 `cache_read / (uncached_input + cache_read + cache_write)` 统计整体命中率，同时计入首轮、压缩与后台请求。

## 验证

运行 `pnpm check` 执行类型检查、构建、未跟踪产物校验和回归测试。测试对照真实 DSH 会话、原生裁剪器、原生压缩引擎与锁文件中的真实 agy-tui 组装/匹配逻辑，不调用外部模型。

### 快速回归

先在包目录运行 `pnpm test:fast`，验证续接字节、会话头策略、O(budget) UTF-8 切边、提前压缩、计量诊断及与真实 `agy-tui` `turnOf` 的逐项对照。

运行 `pnpm test:restart`，第一进程通过真实 DSH 压缩模块提交摘要，验证压缩请求通过本地 `agy-tui` `kept` 前缀匹配（对照组失配）、零磁盘 KV 文件与干净压缩后前缀；第二进程跨进程重建同一会话，验证请求前缀逐字节一致且通过本地 `agy-tui` `parkedPrefixMatches` 校验（离线校验仅证明客户端前缀重建与匹配，服务端实际命中需按下方在线计量核对）。需要对照其他本机版本时，可用 `AGY_TUI_DIR` 和 `DSH_COMPACTION` 指定路径。

### 最短 Web 验收

在独立测试项目隔离测试分支，固定母会话、模型、推理等级、输入与运行版本进行多步对话，按 `magpie usage --csv --provider agy-tui today`（并记录期间的服务端重试与后台调用）核对：

1. 主请求与自动压缩带有相同的 `dsh-main-*` 会话标识，后台定期报告带有独立的 `dsh-timeline-*` 标识。
2. 自动压缩发生时，压缩请求继承主会话推理档位与 `maxTokens` 并在同一作用域内出现 `cache_read > 0`；压缩提交后的首条主请求建立精简后的新前缀缓存，未遇服务端淘汰或重试时后续步骤恢复高读数。
3. 同一会话连续触发多份定期报告时，首份报告体积受 `reportBytes` 约束，第 2 份起在独立报告会话中出现稳定缓存读数（且不中断主会话缓存）。

### 本地计量核对

执行 `node scripts/diagnose.mjs counts.json`。输入 JSON 的 `gateway` 和 `calls` 都按时间升序排列。每项包含未缓存 `input`、缓存读 `read`、输出 `output` 和可选缓存写 `write`。每次只比较一个上游会话内连续的普通模型调用，不能混入其他会话、工具交接占位或延迟补报。

```json
{"gateway":[{"input":115545,"read":0,"output":552}],"calls":[{"input":57730,"read":57383,"output":394},{"input":115545,"read":0,"output":158}]}
```

也可执行 `node scripts/diagnose.mjs counts.json conversation.db /path/to/agy-tui`。显式提供可信的本机插件目录会加载其中的 `live.mjs`，只读 `gen_metadata` 表中的计量，替代 JSON 的 `calls`。不会遍历账号、抓取正文、改写数据库或修改网关账单。缺少表、计数不能匹配或有多个分组解时停止。`hiddenHits` 表示同一请求先命中随后零读的次数，不能直接当作费用差额。
