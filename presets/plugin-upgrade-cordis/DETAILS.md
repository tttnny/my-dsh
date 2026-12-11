# plugin-upgrade-cordis 详情

> 本文档是 [README.md](./README.md) 的补充：官方创造模式的对比、组成、随包技能、声明形态、安装与验证、已知边界与许可。

## 与官方创造模式的异同

| | 官方 `cordis`（创造模式） | 本 preset（插件升级创造模式） |
| --- | --- | --- |
| persona / 工具矩阵 / 计划 / 压缩 / 子代理 | — | **逐字相同**（`plugin-upgrade-cordis.patch.yml` 是官方 `presets/cordis.patch.yml` 抄一份，只改行 id、`config.id`、显示名与说明、`config.order`，再在 `skill-filesystem` 行加一个 custom root） |
| 技能目录 | 官方随附 1 个（`dsh-doc`） | **同一行再加一个 custom root**，多出本包的 12 个插件工程技能（官方那个照旧在列） |
| 显示名 / order | 创造模式 / 5 | 插件升级创造模式 / 6 |

`skill-filesystem` 那一行只改了 `customSkillDirs`：在官方那条之前插入本包的根，其余字段一字未动。

抄本的基线随 DSH 走：**抄本必须与运行中的 DSH 同一个版本**。官方 `presets/*.patch.yml` 每一版都可能动——0.2.2-rc.2 就动了三处（persona 前缀补一句「You help the user customize DeepSeek Harness itself.」、`tool-subagent-control` 加 `config.interrupt: false`、persona 上方那条注释改写）。抄本落后不会报错，只会静默地与官方不一致；**唯一会当场炸的是引用了已被删掉的提示词变量**（如 0.2.0-rc.2 删掉的 `{{cwd}}`：变量严格解析，抛错即整轮请求失败），见下面「已知边界」。

## 组成

```
plugin-upgrade-cordis/
├── package.json                       # bundle 声明：dsh.bundle.patch + exports["./package.json"]
├── plugin-upgrade-cordis.patch.yml    # preset 声明与全部组合行（= 官方 cordis 行 + 本包技能根）
├── README.md                          # 给人看的三段
├── DETAILS.md                         # 本文件
├── UPSTREAM.md                        # 上游来源、钉住的 commit、再同步步骤与哈希配方
├── check-upstream.mjs                 # 上游同步检查：在线看漂移，--verify 查完整性，--write 重建锁
├── upstream-lock.json                 # 钉住的 commit ＋ 12 个技能的树哈希（v1）
├── skills/                            # 12 个技能目录（上游逐字，各带自己的 references/ scripts/ examples/）
│   ├── plugin-upgrade/  plugin-fast-adapt/  plugin-workflow/  plugin-write/
│   ├── plugin-test/  plugin-release/  plugin-runtime-debug/
│   ├── plugin-fleet-sweep/  plugin-heavy-dep/  dsh-upgrade-audit/
│   ├── dsh-benchmark-case/  generic-migration/
│   └── LICENSE                        # 上游 MIT 许可原文
└── upstream/                          # 上游 skills/README.md、README.en.md（原文，不参与技能发现）
```

`skills/` 根下**只有 12 个技能目录与一个非 `.md` 文件**（`LICENSE`）。技能发现对根下的每个目录找 `<dir>/SKILL.md`、对根下的每个 `.md` 文件当扁平技能解析——上游那两份 `skills/README*.md` 因此挪到 `upstream/`，否则每次装载都会各报一条 `missing YAML frontmatter` 警告。

## 随包技能

| 技能 | 做什么 |
| --- | --- |
| `plugin-upgrade` | 只读检查、已装插件升级、宿主版本兼容迁移；七类触点 + 版本卡 + 安全回滚 |
| `plugin-fast-adapt` | 直连官方 `docs/upgrade-guide/` 与 npm dist-tags：探环境、定目标版本、扫插件代码命中哪几条破坏性变更并给官方修法；带插件脚手架、性能体检、宿主启动日志诊断 |
| `plugin-workflow` | 跨阶段编排插件生命周期：能力菜单、阶段账本、一次授权贯穿 |
| `plugin-write` | 写 DSH 插件：仓库模式与扩展形态选择、命名校验、版本适配 |
| `plugin-test` | 为插件变更选最小充分测试层级；含版本迁移的七触点测试流程 |
| `plugin-release` | 打包、发布与分发：发布轨选择、未发布 cohort 安装、CI 门禁与回滚 |
| `plugin-runtime-debug` | 依宿主源码接口排查 Web 插件运行时故障（粘贴 / 附件 / 输入机、版本 chip） |
| `plugin-fleet-sweep` | 宿主升级后整队巡检已装插件：逐插件判定与修复发布循环 |
| `plugin-heavy-dep` | 给轻量 Web 插件接重依赖：懒加载 chunk、宿主路由包含防护、SVG 白名单 |
| `dsh-upgrade-audit` | 审计两个 DSH 版本间的外部兼容与回滚，产出 UPGRADE-ADAPTATION 报告 |
| `dsh-benchmark-case` | 把真实升级经验提取成可自动判分的 Harbor 考题 |
| `generic-migration` | 框架无关的迁移方法论（benchmark 侧的 generic 对照组） |

### 版本卡覆盖

`plugin-upgrade` 的正文只留决策流程，版本事实全在 `skills/plugin-upgrade/references/v*.md`——**卡覆盖到哪，技能就能可靠用到哪**。随包（上游 `8bd1848`，查于 2026-11-13）的现状：

| 走廊（`from → to`） | 覆盖 |
| --- | --- |
| `dsh-v0.1.1-rc.1 → dsh-v0.2.2-alpha.3` | ✅ 32 个走廊逐边成卡，索引见 [references/README.md](skills/plugin-upgrade/references/README.md) |
| `dsh-v0.1.7-rc.1 → dsh-v0.1.7-rc.2` | ❌ 未成卡（上游在 `v0.2.0-rc.1` 卡内声明） |
| `dsh-v0.2.0-rc.2 → dsh-v0.2.1-alpha.5`、`dsh-v0.2.1-alpha.5 → dsh-v0.2.2-alpha.2` | ✅ 跳版卡 20 张与 6 张（跳版视图，不是走廊边） |
| `dsh-v0.2.2-alpha.3 → dsh-v0.2.3-alpha.4` | ❌ 上游尚无；部分实测契约变更见下 |

`0.2.2-rc.1 → 0.2.2-rc.2`（1568 个提交、4645 个文件）实测到的插件侧契约变更，供没有卡时直接用：

- `@deepseek-ai/dsh-client-ui-primitives` 删掉 `useAnchoredPosition` / `AnchoredPositionOptions` 导出，改用 CSS 锚点定位；静态引用的插件在页面上静默失效（keyed slot 接管项抛错会整格退位）。
- `Menu` 原生支持二级菜单：`MenuItem.submenu`、`submenuBackLabel`、`useMenuSubmenu`、`SubmenuPanel`、`MenuRow`。
- `ui-model-selection` 新增 list 插槽 `conversation.input.model.options`（owner props：`locked` / `dismiss` / `reportFailure`）；它的宿主菜单在关闭时卸载子树，所以从这一行打开的浮层必须住在常驻插槽里。
- `ui-chat` 新增 hoc 插槽 `conversation.chat.markdown.fence`（按语言分发）与 `MarkdownDelegate.renderCode`（可选）；`FenceCodeBlock` / `FenceMathBlock` 从 primitives 导出。
- `withContinuableReturnGuidance(parentId, prompt)` 换成 `withResultDeliveryGuidance(prompt)`，尾块开头从 `Your parent agent id is ` 变成 `Your final answer is delivered automatically if your `；按旧前缀剥离任务正文的插件会把整段回传指令当成任务。
- `Session.append()` 收批次；`dsh-tools` 新增 `ToolContextUnavailableError` 与 `APPROVAL_*` 常量，取消归类新增 `ABORTED`。
- 新增六个包：`tool-office`、`experimental/terminal-panel`、`mcp/mcp-manager`、`client/ui-account-notifications`、`util/error`（`HarnessError` 基类）、`util/ripgrep`；删除五个：`account-controller`、`deepseek-account-platform`、`agent-team-profile`、`web-search-exa`、`web-search-perplexity`。

完整索引在 [references/README.md](skills/plugin-upgrade/references/README.md)，**按 `from → to` 走廊读，不按文件名顺序**。目标版本没有卡时，**同步上游解决不了**——那正是随包 `dsh-upgrade-audit`（对比两个版本、产证据）与 `plugin-workflow`（编排）的用武之地；产出的证据可以回馈成上游的一张新卡。

## 声明形态

一个 preset 由**插件组合包（bundle）**声明：`package.json` 的 `dsh.bundle.patch` 指向本目录的 `plugin-upgrade-cordis.patch.yml`，该 patch 往 profile 树里插一条 `@deepseek-ai/dsh-agent-preset` 行；preset 的组合行整体进这一行的 `config.plugins`，显示名与描述是 `config.name` / `config.description`，preset id 是 `config.id`。

`order: 6`：官方 `cordis` 的 order 为 5，本 preset 排在其后。抄本的 order 登记在 [preset-copies.json](../../tools/lib/preset-copies.json)。

### 技能根为什么写成包名而不是相对路径

preset 行按**声明它那棵树**的 `baseUrl` 导入；bundle patch 的行整体合入 profile 的根 include，所以这个 `baseUrl` 是 **profile 目录**（`file:///<DSH_HOME>/profiles/web/`），不是本 preset 目录。`./skills` 这种相对写法会落到 profile 下、永远够不到本目录，结果是 `skill-filesystem` 拿不到任何自定义技能。

所以两个根都用 `!!js` 算绝对路径：

```yaml
- !!js process.getBuiltinModule('node:path').join(process.getBuiltinModule('node:path').dirname(process.getBuiltinModule('node:module').createRequire(baseUrl).resolve('@lynn123411/dsh-preset-plugin-upgrade-cordis/package.json')), 'skills')
```

`createRequire(baseUrl).resolve(本包名)` 成立的**前提是本包已装进该 profile**——这正是 bundle 安装做的事。数组第一条（上面这条）是本包新增的，第二条是官方 `cordis` 行原有的写法（`@deepseek-ai/dsh-agent-preset/package.json`），一字未改；**顺序即优先级**。

## 安装与启用

```bash
# 装进 profile（npm 包名）
dsh plugin --profile web add @lynn123411/dsh-preset-plugin-upgrade-cordis

# 本仓库开发副本：在仓库根执行，命令把目录 link 进 profile 并登记包名
dsh plugin --profile web add ./presets/plugin-upgrade-cordis
```

装完直接在新建会话界面选择「插件升级创造模式」，不必重启。改 `plugin-upgrade-cordis.patch.yml` 之后要触发一次 profile 重新组合才会换上新声明——在插件页或 `plugin_manager` 里开关任一插件即可，之后新建的会话用新那份；`skills/` 由 `skill-filesystem` 直接读盘，改完下一次读取就是新内容（细则见仓库 `docs/rules/presets.md`「安装与启用」）。

## 验证

`pnpm check` 一次跑四道门禁：随包技能的完整性与形态（离线）、提示词变量（`preset-copy --variables`）、本 patch 的组合解析、随包技能的真装载（`preset-skills`）。跨文件的**另一道**——**抄本与已装内核的官方 `cordis.patch.yml` 逐行一致**——由 `node scripts/check/assert-ledger.mjs` 判据 11 查（登记表在 `tools/lib/preset-copies.json`，只放行顶部注释、行 id 与显示名、`order`、`skill-filesystem` 多一条自定义技能根这四处），官方动了它就红，不必再手工 `diff`。

**组合解析**——把本目录的 patch 叠到 web profile 上：

```bash
node "<DSH 安装>/node_modules/@deepseek-ai/dsh/lib/bin.js" \
  --profile web --patch presets/plugin-upgrade-cordis/plugin-upgrade-cordis.patch.yml --dump-config
# exit=0；输出里出现 preset-plugin-upgrade-cordis 行与其 config.plugins
```

`--dump-config` 只组合、不装载、**不求值 `!!js`**，所以它证明 patch 能解析，不证明技能根算得对。

**随包完整性与形态（离线，必跑）**——`check-upstream.mjs --verify` 一次查三件事：`skills/` 根下只有 12 个技能目录与 `LICENSE`（没有会被当成扁平技能的散 `.md`）、每个目录的 `SKILL.md` frontmatter `name` 等于目录名且带 `description`、12 个技能的树哈希与 `upstream-lock.json` 逐一对上：

```bash
node presets/plugin-upgrade-cordis/check-upstream.mjs --verify
# 期望：PASS 12 skills match the lock (oh-my-dsh/dsh-plugin-upgrade-skill@8bd1848a)
# exit 0=一致；1=本地内容/形态漂了；2=锁缺失或读不到
```

**该不该同步上游（在线）**——比对钉住提交与上游当前 `main` 上 `skills/` 的 git tree sha，只认收录范围内的变更：

```bash
node presets/plugin-upgrade-cordis/check-upstream.mjs
# identical，或列出 skills/ 下的变更文件；exit 1=该同步，exit 2=问不到（网络 / 限流，可设 GITHUB_TOKEN）
```

比树 sha 而不是比 compare 接口的文件清单，是因为那个清单上限 300 个文件：窗口一大，`skills/` 下的改动会被截掉、报成「无需同步」。清单只用来告诉你改了哪些，超出上限时改走稀疏克隆 + `diff -rq`。

`--verify` 只查形态与完整性，**不查技能发现**。要查发现跑 `node tools/probes/preset-skills.mjs --preset plugin-upgrade-cordis`：它用真实的 `@deepseek-ai/dsh-skill-filesystem`，以 `customSkillDirs=[<本目录>/skills]`、`includeDefaultRoots: false`、`watch: false` 构造 `FileSystemSkillProvider`，`list({ cwd })` 应给 12 个 `source=custom` 候选、0 条 `logger.warn`，逐个 `get()` 都能取到正文——这正是 preset 那一行在宿主里跑的同一条代码路径。

**真装载**——隔离 `DSH_HOME` 的 profile 里 `dsh plugin add` 本目录后 boot（`--port 0 --no-open`），在新会话里选中本 preset，打开 `/` 菜单的「技能」段：应与官方的 `dsh-doc` 同时在列。实测记录见下。

### 适配记录（0.3.0-alpha.1，2026-12-11）

官方 `cordis.patch.yml` 相比 0.2.3-alpha.4 仅将 order 从 4 调整为 5；本 preset 保留 order 6，抄本基线与兼容声明跟到 0.3.0-alpha.1。上游技能树与锁定提交一致。

### 适配实测记录（0.2.3-alpha.4，2026-12-06）

官方 `cordis.patch.yml` 与 0.2.3-alpha.3 逐字相同，抄本基线已跟到 alpha.4；上游技能树与锁定提交一致。

### 适配实测记录（0.2.3-alpha.3，2026-11-28）

官方 `cordis` 删除 `tool-fs` 行的 `applyPatch: false` 配置，抄本已同步；上游技能树没有变化。

### 适配实测记录（0.2.3-alpha.2，2026-11-27）

官方 `cordis` 的 `tool-skill` 增加 `excludedSkills: [official-plugins, personalized-pages]`，抄本已同步；归一比对通过。上游技能树与锁定提交一致，`pnpm check` 通过：组合解析、提示词变量和 12 个技能的加载均正常。

### 适配实测记录（0.2.2-rc.3，2026-11-13）

运行中的 DSH 升到 0.2.2-rc.3。官方 `cordis.patch.yml` 在 rc.2 → rc.3 之间一字未动，抄本按 `--recopy` 只把顶部基线标注跟到 rc.3；这一版的动作在随包技能：上游从 `ef07576` 走到 `8bd1848`（2026-11-05），`skills/` 有实质改动。

- 新增技能 `plugin-fast-adapt`（直连官方 `docs/upgrade-guide/` 与 npm dist-tags，不依赖人工卡片），收录 12 个技能。
- `plugin-upgrade` 的版本卡从 20 张补到 32 张：新增 `v0.2.0-rc.2`、`v0.2.1-alpha.1..5`、`v0.2.1-rc.1/3/4/5`、`v0.2.2-alpha.2/3` 与两张跳版卡，走廊覆盖到 `0.2.2-alpha.3`；`SKILL.md`、`pre-flight`、`troubleshooting`、`verify-runtime.mjs` 一并更新。
- `--official-diff`：官方 `cordis.patch.yml` 在 0.2.2-rc.2 → 0.2.2-rc.3 之间一字未动；`--recopy` 后 `--diff` ok（归一后与已装 0.2.2-rc.3 的官方一致）。
- `check-upstream.mjs --verify` PASS（12 个技能的树哈希与锁一致，集合哈希 `sha256-e30fa89a…`）；在线模式报 `identical`。
- `--dump-config` exit 0，组合 23 行，`preset-plugin-upgrade-cordis` 行与它的 `config.plugins` 齐全，`order` 6。
- `--variables` PASS：提示词变量仍只落在 `{{model}}`，0.2.2-rc.3 的 `agent-loop` 注册表里有它。
- 真装载探针（真实 0.2.2-rc.3 的 `FileSystemSkillProvider` + `customSkillDirs=[skills/]`）：12 个候选、`source=custom`、0 条警告、12 个 `SKILL.md` 正文全部可加载。
- `tools/host-smoke.mjs` PASS（0.2.2-rc.3 上组合解析通过、首页 200、七个客户端 bundle 取得到、启动日志无装载异常）。
- `assert-ledger.mjs` 判据 11（抄本与已装官方一致）通过。

### 适配实测记录（0.2.2-rc.2，2026-11-12）

运行中的 DSH 升到 0.2.2-rc.2 后按 [UPSTREAM.md](./UPSTREAM.md)「再抄官方 preset」重抄一遍。这版官方动了三处，抄本都已跟上：persona 前缀补一句「You help the user customize DeepSeek Harness itself.」、`tool-subagent-control` 加 `config.interrupt: false`、persona 上方那条注释改写。同一版官方 `@deepseek-ai/dsh-agent-preset` 随附的技能从 4 个并成 1 个 `dsh-doc`，本 preset 的 `skill-filesystem` 行照旧在它之前插本包的技能根。

- `--diff` ok：归一后与已装 0.2.2-rc.2 的官方 `cordis.patch.yml` 一致。
- `check-upstream.mjs --verify` PASS（11 个技能的树哈希与锁一致）。
- `--dump-config` exit 0，组合 23 行，`preset-plugin-upgrade-cordis` 行与它的 `config.plugins` 齐全，`order` 6。
- `--variables` PASS：提示词变量仍只落在 `{{model}}`，0.2.2-rc.2 的 `agent-loop` 注册表里有它。
- 真装载探针（真实 0.2.2-rc.2 的 `FileSystemSkillProvider` + `customSkillDirs=[skills/]`）：11 个候选、`source=custom`、0 条警告、11 个 `SKILL.md` 正文全部可加载。
- `tools/host-smoke.mjs` PASS（0.2.2-rc.2 上组合解析通过、首页 200、七个客户端 bundle 取得到、启动日志无装载异常）。
- `assert-ledger.mjs` 判据 11（抄本与已装官方一致）通过。

### 适配实测记录（0.2.2-rc.1，2026-11-04）

运行中的 DSH 升到 0.2.2-rc.1 后按 [UPSTREAM.md](./UPSTREAM.md)「再抄官方 preset」重抄一遍。这版官方动了三处，抄本都已跟上：`tool-fs` 新增 `config.applyPatch: false`（默认不加 `apply_patch` 工具）、删掉 `tool-subagent-list-agents` 行、`tool-subagent` 的 `modelSelectionSettings: true` 拆成 `modelSelection: true` + `modelDiscovery: true`。源码 checkout 没有 `dsh-v0.2.2-rc.1` tag，三方合并的 base 取本机已装的 0.2.1-rc.2 官方文件，结果与走源码 tag 等价。

- `--diff` ok：归一后与已装 0.2.2-rc.1 的官方 `cordis.patch.yml` 一致。
- `check-upstream.mjs --verify` PASS（11 个技能的树哈希与锁一致）。
- `--dump-config` exit 0，组合 23 行，`preset-plugin-upgrade-cordis` 行与它的 `config.plugins` 齐全，`order` 6。
- `--variables` PASS：提示词变量仍只落在 `{{model}}`，0.2.2-rc.1 的 `agent-loop` 注册表里有它。
- 真装载探针（真实 0.2.2-rc.1 的 `FileSystemSkillProvider` + `customSkillDirs=[skills/]`）：11 个候选、`source=custom`、0 条警告、11 个 `SKILL.md` 正文全部可加载。
- `tools/host-smoke.mjs` PASS（0.2.2-rc.1 上组合解析通过、首页 200、六个客户端 bundle 取得到、启动日志无装载异常）。
- `assert-ledger.mjs` 判据 11（抄本与已装官方一致）通过。

### 适配实测记录（0.2.1-rc.2，2026-10-17）

运行中的 DSH 升到 0.2.1-rc.2 后按 [UPSTREAM.md](./UPSTREAM.md)「再抄官方 preset」复核一遍。这版官方**一字未动**：rc.1 与 rc.2 的 `presets/cordis.patch.yml` 逐字节相同，四份官方 preset 都是如此。所以抄本内容保持原样，只把抄本顶部的基线标注、`engines.dsh` 与文档里的版本标注跟到 rc.2。

- `check-upstream.mjs --verify` PASS（11 个技能的树哈希与锁一致），在线模式报 `identical`。
- `--dump-config` exit 0，组合 23 行，`preset-plugin-upgrade-cordis` 行与它的 `config.plugins` 齐全，`order` 6。
- `--variables` PASS：提示词变量仍只落在 `{{model}}`，0.2.1-rc.2 的 `agent-loop` 注册表里有它。
- 真装载探针（真实 0.2.1-rc.2 的 `FileSystemSkillProvider` + `customSkillDirs=[skills/]`）：11 个候选、`source=custom`、0 条警告、11 个 `SKILL.md` 正文全部可加载。
- `tools/host-smoke.mjs` PASS（rc.2 上组合解析通过、首页 200、五个客户端 bundle 取得到、启动日志无装载异常）。
- `assert-ledger.mjs` 判据 11（抄本与已装官方一致）通过。

### 适配实测记录（0.2.1-rc.1，2026-10-17）

运行中的 DSH 升到 0.2.1-rc.1 后按 [UPSTREAM.md](./UPSTREAM.md)「再抄官方 preset」复核一遍。这版官方**一字未动**：`node tools/kernel-diff.mjs 0.2.1-alpha.5 --from-source --presets` 报四份官方 preset 一字未动，`--declared` 报本仓声明过的 22 个宿主包内容差异 0。所以抄本内容保持原样，只把抄本顶部的基线标注、`engines.dsh` 与文档里的版本标注跟到 rc.1。

- `check-upstream.mjs --verify` PASS（11 个技能的树哈希与锁一致），在线模式报 `identical`。
- `--dump-config` exit 0，组合 23 行，`preset-plugin-upgrade-cordis` 行与它的 `config.plugins` 齐全，`order` 6。
- `--variables` PASS：提示词变量仍只落在 `{{model}}`，0.2.1-rc.1 的 `agent-loop` 注册表里有它。
- 真装载探针（真实 0.2.1-rc.1 的 `FileSystemSkillProvider` + `customSkillDirs=[skills/]`）：11 个候选、`source=custom`、0 条警告、11 个 `SKILL.md` 正文全部可加载。
- `tools/host-smoke.mjs` PASS（rc.1 上组合解析通过、首页 200、五个客户端 bundle 取得到、启动日志无装载异常）。
- `assert-ledger.mjs` 判据 11（抄本与已装官方一致）通过。

### 适配实测记录（0.2.1-alpha.5，2026-10-17）

运行中的 DSH 升到 0.2.1-alpha.5 后按 [UPSTREAM.md](./UPSTREAM.md)「再抄官方 preset」复核一遍。这版官方**一字未动**：`@deepseek-ai/dsh-web-app` 的 `presets/cordis.patch.yml` 与 alpha.4 的那一份逐字节相同（`git diff dsh-v0.2.1-alpha.4 dsh-v0.2.1-alpha.5 -- packages/bundle/web-app/presets/cordis.patch.yml` 无输出），四份官方 preset 都是如此。所以抄本保持原样，只把版本声明与文档里的版本标注跟到 alpha.5。

- `diff -u <官方 cordis.patch.yml> plugin-upgrade-cordis.patch.yml`：只剩三处既定差异（顶部注释、行 id / 显示名 / `order`、`skill-filesystem` 多一个 custom root）；这一条现在是自动门禁（`assert-ledger.mjs` 判据 11）。
- `--dump-config` exit 0，组合 23 行，`preset-plugin-upgrade-cordis` 行与它的 `config.plugins` 齐全，`order` 6。
- `check-upstream.mjs --verify` PASS（11 个技能的树哈希与锁一致），在线模式报 `identical`。
- 真装载探针（真实 0.2.1-alpha.5 的 `FileSystemSkillProvider` + `customSkillDirs=[skills/]`、`includeDefaultRoots: false`、`watch: false`）：11 个候选、`source=custom`、0 条警告、11 个 `SKILL.md` 正文全部可加载、`resourceBase` 指向各自的技能目录。
- `tools/host-smoke.mjs` PASS（alpha.5 上组合解析通过、首页 200、五个客户端 bundle 取得到、启动日志无装载异常）。
- 提示词变量扫描仍只落在 `{{model}}`：0.2.1-alpha.5 的 `agent-loop` 也只注册 `model` 与 `provider` 两个变量。

### 适配实测记录（0.2.1-alpha.4，2026-10-15）

运行中的 DSH 升到 0.2.1-alpha.4 后按 [UPSTREAM.md](./UPSTREAM.md)「再抄官方 preset」重抄一遍。这版官方只动了一处，抄本已跟上：`config.plugins` 末尾新增 `tool-plugin-market` 行（`@deepseek-ai/dsh-plugin-market/tools`，与 `tool-plugin-manager` 同款 `disabled: !!js "!ctx.get('profileContext')"`）。

- `diff -u <官方 cordis.patch.yml> plugin-upgrade-cordis.patch.yml`：只剩三处既定差异（顶部注释、行 id / 显示名 / `order`、`skill-filesystem` 多一个 custom root）；这一条现在是自动门禁（`assert-ledger.mjs` 判据 11）。
- `--dump-config` exit 0，组合树里 `preset-plugin-upgrade-cordis` 行与它的 `config.plugins` 齐全。
- `check-upstream.mjs --verify` PASS（11 个技能的树哈希与锁一致），在线模式报 `identical`。
- 提示词变量扫描仍只落在 `{{model}}`：0.2.1-alpha.4 的 `agent-loop` 也只注册 `model` 与 `provider` 两个变量。

### 适配实测记录（0.2.1-alpha.3，2026-10-15）

运行中的 DSH 升到 0.2.1-alpha.3 后按 [UPSTREAM.md](./UPSTREAM.md)「再抄官方 preset」重抄一遍。这版官方只动了两处，抄本都已跟上：plan-mode 那句改成「until the user approves your plan through exit_plan_mode」，子代理两行删掉 `toolFilter.deny` 的 `schedule_*`（子代理从此照官方拿得到 `schedule_*` 工具）。

- `diff -u <官方 cordis.patch.yml> plugin-upgrade-cordis.patch.yml`：只剩三处既定差异（顶部注释、行 id / 显示名 / `order`、`skill-filesystem` 多一个 custom root）。
- `--dump-config` exit 0，组合树里 `preset-plugin-upgrade-cordis` 行与它的 `config.plugins` 齐全。
- `check-upstream.mjs --verify` PASS（11 个技能的树哈希与锁一致），在线模式报 `identical`。
- 裸探针（真实 0.2.1-alpha.3 的 `FileSystemSkillProvider` + `customSkillDirs=[skills/]`、`includeDefaultRoots: false`、`watch: false`）：11 个候选、`source=custom`、0 条警告、11 个 `SKILL.md` 正文全部可加载、`resourceBase` 指向各自的技能目录。
- 提示词变量扫描仍只落在 `{{model}}`：0.2.1-alpha.3 的 `agent-loop` 也只注册 `model` 与 `provider` 两个变量。

> 本轮没有重跑真装载与浏览器里的选择器那一段。

### 适配实测记录（0.2.1-alpha.2，2026-10-11）

隔离 `DSH_HOME` 里建一个只挂 `dsh-base` + `dsh-web-app` + 本目录的 web profile（`pnpm install` 重建 `link:`），boot（`--port 0 --no-open`）**无任何启动诊断**；`--dump-config` exit 0，组合树里 `preset-plugin-upgrade-cordis` 行的 `config.plugins` 与官方 `cordis` 逐行对齐（只剩三处既定差异：行 id、显示名 / order、`skill-filesystem` 多一个 custom root）。裸探针（真实 `FileSystemSkillProvider` + `customSkillDirs=[skills/]`，取 0.2.1 的 `get(candidate, options)` 签名）给：11 个候选、`source=custom`、0 条警告、11 个 `SKILL.md` 正文全部可加载。

**提示词变量是这一版的重点**：0.2.1 的 `agent-loop` 只注册 `model` 与 `provider` 两个变量（`cwd` 已删，工作目录改由 `working-directory` 服务的 context 注入），而 `{{…}}` 严格解析、未注册即抛错。本 preset 的 patch 现在只引用 `{{model}}`——`grep -oE '\{\{[a-zA-Z_]+\}\}' <patch>` 的结果必须落在 `model` / `provider` 之内。

> **选择器里的会话形式**：0.2.0 的记录（本包 11 个技能全部在列、order 第 6 位）仍然成立，本轮没有在浏览器里重跑选择器那一段。

### 适配实测记录（0.2.0-rc.2，2026-10-06）

隔离 `DSH_HOME`（复制 web profile 后 `pnpm install` 重建 `link:`）装本目录并 boot，无任何启动诊断；选择器按 order 列出：

```
标准模式  PTC 模式  极简模式  创造模式  极简-文件  插件升级创造模式(第 6 位)
```

选中「插件升级创造模式」后，`/` 菜单「技能」段列出官方 4 个 + 本包 11 个（`dsh-benchmark-case`、`dsh-upgrade-audit`、`generic-migration`、`plugin-fleet-sweep`、`plugin-heavy-dep`、`plugin-release`、`plugin-runtime-debug`、`plugin-test`、`plugin-upgrade`、`plugin-workflow`、`plugin-write` 全部在列）。同一次跑的裸探针（真实 `FileSystemSkillProvider` + `customSkillDirs=[skills/]`）给：11 个候选、`source=custom`、0 条警告、每个 `SKILL.md` 正文可加载，`resourceBase` 指向各自的技能目录。

## 已知边界

- **上游技能正文按上游仓库根写**：`dsh-benchmark-case` 提到 `benchmark/tasks/`、`scripts/validate.mjs`，`plugin-release` / `plugin-test` 提到上游的 cohort 与快照目录。这些**不是本包内容**，本包只随 `skills/`——用到那些技能时按上游仓库（或用户自己的插件仓库）的实际布局走。上游的 `scripts/`、`benchmark/`、`paper/` 一律未收录。
- **抄本的基线会随 DSH 漂**：`plugin-upgrade-cordis.patch.yml` 抄自 0.3.0-alpha.1 的官方 `cordis`，官方每版都可能改它。升级 DSH 后要按新版官方文件重抄一遍（步骤见 [UPSTREAM.md](./UPSTREAM.md)「再抄官方 preset」）。抄本落后不会报错，只会静默地少几个插件行；**唯一会当场炸的是引用已被删掉的提示词变量**——那种情况下这一轮的请求会以 `unknown prompt variable` 失败，而 preset 照旧出现在选择器里。
- **`engines.dsh` 按 semver 管不到预发布版**：预发布版的匹配受 semver 规则限制：只有版本范围中明确包含相同主、次、修订号的预发布版本才会匹配；当前范围见 `package.json`。
- **技能正文逐字复制、不做本地改写**：要改内容就改上游，再按 [UPSTREAM.md](./UPSTREAM.md) 重新同步，否则下次同步会把本地改动冲掉。`check-upstream.mjs --verify` 就是用来抓这种「本地被改过」的。
- **上游更新了要不要跟**：只看 `skills/` 下的变更——`node check-upstream.mjs` 说了算；上游的 `benchmark/` / `paper/` / CI 再热闹也与此无关。**卡缺口（见上「版本卡覆盖」）不是同步能解决的**，那种目标版本要用 `dsh-upgrade-audit` 自己产证据。
- 上游 `skills/README.md` 的收录清单与作者表保留在 `upstream/`，便于对照。

## 许可证

包自身 `license: MIT`（见 `package.json`）。`skills/` 下的技能内容来自 [oh-my-dsh/dsh-plugin-upgrade-skill](https://github.com/oh-my-dsh/dsh-plugin-upgrade-skill)（MIT），许可证原文随包放在 `skills/LICENSE`。
