# 插件（`plugins/dsh-<name>/`）

创造模式下开发插件时，先按下表读取当前任务的细则，再按本页「验证」检查改动。会话里有插件工程技能时，用它查通用做法，本仓库的开发副本、验证和发布按这里的规则执行。

## 按分支取细则

| 这一步在做什么 | 细则 |
| --- | --- |
| 建或校验开发软链、加载新构建、排查 `Cannot find package` | [开发副本](./dev-copy.md) |
| 声明客户端服务依赖、挂载客户端组件、排查页面上缺失的插件 | [客户端接线](./client-wiring.md) |
| 注册插件配置卡、确定 key、排查入口缺失或标题回退 | [配置页](./plugin-config-page.md) |
| 选宿主控件、改样式、验浏览器交互 | [插件界面](./plugin-ui.md) |
| 做插件详情配图、参考宿主示意图 | [详情配图](./plugin-preview.md) |
| 自建 LLM 适配器的 usage 映射 | [Usage 映射](./llm-adapter.md) |
| 核对宿主契约或处理内核升版 | [内核升版](./kernel-upgrade.md) |
| 发布、检查打包清单、查已发布版本或处理退役 | [发版与退役](./release.md) |
| 找仓库脚本及其参数 | [工具索引](../../tools/README.md) |

## 目录与包名

一个插件一个目录，目录名 `dsh-<name>`，npm 包名 `@lynn123411/dsh-<name>`，目录内含 `README.md`。以 bundle 包发布，在 `package.json` 声明 `dsh.bundle.patch`。安装登记和开发软链见[开发副本](./dev-copy.md#建立与校验)。

新建插件用 `node tools/new-plugin.mjs dsh-<name>`（`--host-only` 只生成宿主半边）。按工具输出填写 `src/` 的 TODO，并按[根 README 规则](./to-readme.md)登记新包。

## 许可

各包自己的许可由 `package.json` 的 `license` 字段声明，仓库根与各包目录顶层不另附许可文书；vendored 内容保留其随附许可。根 `README.md`「许可证」段的措辞随本条（版式见 [to-readme.md](./to-readme.md)）。

## 插件 README

正文固定七节（范例 `plugins/dsh-notify-user/README.md`），顺序与名称都不改：一级标题 `# @lynn123411/dsh-<name>` 下面先用一段话概括这个插件是什么，然后依次是 `## 概述`、`## 安装与开关`、`## 配置`、`## 实现`、`## 模型体验`、`## 限制`、`## 验证`。随包带第三方内容的包（vendored 技能、上游产物）在 `## 验证` 之后另加一节 `## 上游`，写清来源地址、取的是哪一份产物、许可与本地改动；没有第三方内容的包不写这一节。README 是包的唯一长文档：装配形态、配置项、实现细节、验证清单都写在这里，不再另设 `DETAILS.md`。

插件页的详情文档由 `docs/DETAIL.md` 和 `docs/DETAIL.zh.md` 各引用一张同目录的图。`locale/<语言>.json` 的 `meta.detail` 指向对应文档，`files` 带 `docs`。用 `node scripts/check/assert-detail.mjs` 检查文件和配图。选材、宿主风格示意图和复刻界面的做法见[详情配图](./plugin-preview.md)。

正文写当前行为，包版本读 `package.json`。上游来源和版本集中放在 `## 上游`，验证一节只写运行方法和对应断言。

## 版本与依赖

- `engines.dsh` 写**大于等于当前版本**的 SemVer 范围（`>=` + 当前 DSH 版本），不写精确版本；当前版本以运行中的 DSH 为准，本文件不复述具体号。
- 所有 `@deepseek-ai/dsh-*` 的 `peerDependencies` / `devDependencies` 与 `engines.dsh` 写**同一个**范围字符串；改完跑 `pnpm install --lockfile-only` 同步 lock 的 importers 段。
- `@deepseek-ai/cordis` 与 `@deepseek-ai/schemastery` 各自跟随目标内核声明。同一 `engines.dsh` 下界的包使用相同区间。用 `node tools/dsh-baseline.mjs --check` 查整仓偏差，阶段升版用 `--only` 核对实际改动的包。
- **内核升版后的批量跟随**：`node tools/dsh-baseline.mjs --write` 一次改齐全部包的上面三处（目标值从运行中内核读，没有运行实例时取最近启动的实例；有依赖声明的包改完跑 `pnpm install`，没有依赖的包跳过安装并删掉空 lock）；`--bump patch` 顺带升版本号。哪一处漂了由 `node scripts/check/assert-ledger.mjs` 抓，落盘前可以先跑一次 `dsh-baseline.mjs --check` 看齐没齐。
- **手工写死的内核版本也要跟**：包内自检脚本的断言与注释、`README.md` 等文档、patch 中写到的内核版本，必须与本包 `engines.dsh` 中 `>=` 后的版本号一致。历史实测记录不进文档，`skills/`、`upstream/` 的 vendored 内容保留原文。
- **字面量检查范围**：`assert-ledger.mjs` 判据 10 扫描包目录内的 `.md`、`.yml` / `.yaml` 与 `.mjs` / `.js` / `.ts` / `.tsx` / `.jsx`。脚本只查同一行含「内核 / dsh / engines」语境词的版本号，文档与 YAML 直接扫描，README 的 `## 上游` 一节除外（记的是上游产物的版本）；以 `DETAILS` 开头的文件及 `skills/`、`upstream/`、`lib/`、`dist/`、`tmp/` 等目录跳过。完整范围与匹配规则见[判据实现](../../scripts/check/assert-ledger.mjs)。
- 兄弟 preset 的同一规则见 [presets.md](./presets.md)「版本与依赖」。
- **一次完整跟随**（先看宿主变动、再 preset、再 plugins、最后按 CI 重跑）见 [kernel-upgrade.md](./kernel-upgrade.md)；这一节只写声明怎么改。

## 宿主契约

版本范围声明与兼容验证分别核对。按插件实际调用的工具、服务、事件、slot 与数据契约查目标版，流程见 [内核升版](./kernel-upgrade.md)。Host 或 bundle patch 涉及 Loader 条目时，按 [preset 规则](./presets.md) 的「YAML 与 Loader 校验」验组合与真装载。直接读 patch 的自检使用目标 Loader 或 Include 的解析入口，覆盖 `!!js` 和 group 条目。

Host HTTP 路由默认要求认证。直接注册到 Web Server 的路由使用传入的 Peer 判定访问权限，写操作核对 owner。测试覆盖已认证请求和匿名请求。Web 入口通过 `webserver/entry-url` 组装，Token Provider 负责登录交换。

使用 `ctx.connection.fetch.register` 注册精确路径时，Connection 的 `/api` 入口要求认证，共享处理器做 owner 校验，通过后调用 `fetch(Request)`。参考[试判路由的宿主测试](../../plugins/dsh-subagent-judge-dispatch/scripts/smoke-host.mjs)，覆盖匿名 401、非 owner 403、owner 执行，以及拒绝请求时业务回调未执行。

## 验证

在改动包目录跑 `pnpm check`。包没有 `check` 时，按该包的 `scripts` 验证。需要安装依赖时，在包目录跑 `pnpm install`。

**内核基线**由 `node tools/dsh-baseline.mjs --check` 比较在用内核与包声明。提交钩子只检查改动包，见[提交闸门](#提交闸门)。

跨文件一致性由 `node scripts/check/assert-ledger.mjs` 检查，编号见[台账判据](#台账判据)。文档用「`工具名` 的工具面是八个字段、十一条描述」把数字与具体工具绑定。完整检查在构建后从实际注册的工具定义数输入字段和描述，描述包含工具自述以及输入和输出 schema 的描述。

跨包改动和文档检查按[仓库级 check 与 CI](#仓库级-check-与-ci)选择检查范围。

### 台账判据

| 编号 | 一致性检查 |
| --- | --- |
| 1 | 包名与目录名 |
| 2 | `engines.dsh` 与同包的 DSH 依赖范围 |
| 3 | Cordis 与 Schemastery 的内核基线 |
| 4 | 包的许可声明 |
| 5 | 发布清单内的文件和 bundle patch |
| 6 | 插件和 preset README 的版式及链接 |
| 7 | 根 README 与现役包目录 |
| 8 | preset 顺序及其台账 |
| 9 | 开发 profile 里的软链接 |
| 10 | 源码和文档里的内核版本 |
| 11 | preset 抄本与内核官方版本 |
| 12 | 包管理器版本与安装约定 |
| 13 | 现役路径与归档引用 |
| 14 | 插件文档与构建产物中的工具字段和描述 |
| 15 | scoped 包的公开发布声明 |

### 证明断言有牙齿（变异测试）

新增或翻转断言后，把被测行为**改回旧写法**再跑一次，确认那条断言真的 FAIL。默认写的断言很容易恒为真，绿灯不等于守着东西。

几条会让变异测试骗到自己的坑，都是本仓库实测过的：

- **先确认断言脚本打的是 `src/` 还是构建产物**：`dsh-chat-translate` 的 `scripts/test-client-wiring.mjs` 与 `scripts/test-render.mjs`（后者经 `tools/lib/dom-harness.mjs`）读 `lib/client.js`，改完 `src/` 必须先 `pnpm build` 再跑，否则测的还是旧产物——变异后忘了重建，会得到一条假的「断言没抓住」。`dsh-matt-plus` 用 `pnpm test` 自己先构建一次来消除这个前提；`dsh-chat-translate` 的其余脚本与 `dsh-subagent-judge-dispatch` 的决策测试直接打 `src/`。照抄邻居前先看它 `import` 的是哪一边。
  `node scripts/check/assert-artifacts.mjs` 比较 `src/` 与 `lib/` 各自最新文件的修改时间，源码较新或 `lib/` 为空时报错；任一目录不存在，或 `lib/` 含被 Git 跟踪的文件时跳过。仓库级 `check` 在包检查之后运行它。发布另查压缩包清单，见 [发版与退役](./release.md#产物与清单)。只跑单个读取产物的脚本前，先在包目录 `pnpm build`。
- **使用变异工具**：`node tools/mutate.mjs` 要求 `--from` 恰好命中一处，默认还原并核对内容；未提交与未跟踪的文件也能使用。参数见[工具索引](../../tools/README.md)。
- **探针的锚点要唯一**：往源码里塞临时探针时，别拿 `str.replace(x, y, 1)` 打在「文件里第一个 `  return (`」这类到处都有的形状上——它会插进另一个函数，报出来的还是 `Invalid hook call` 这种看不懂的错。锚点带上上下文，或改用 `git apply` 的补丁。
- **收尾核对 `git status --short`**：与变异前的工作区状态比较，确认没有留下变异或引入任务外改动，原有未提交内容仍在。多数包的 `pnpm check` 会重写已被 `.gitignore` 忽略的 `lib/`，这些构建产物不进 `git status`。

### 自检不能依赖跑它的那台机器

`process.platform`、真实探测器、`/Applications` 路径这类宿主事实，会让同一份断言在 macOS 与 CI 的 ubuntu 上给出不同结果：本机绿、CI 红，而那时已经推上去了。

- **要验平台分支，把探测结果做成可注入的替身**，不要在断言里读真环境。样本：`plugins/dsh-kimi-cu/scripts/test-exclusivity.mjs` 的 `fakeDetect`——真探测器在 Linux 上给 `mcp: null`，注册那条链根本跑不到。
- 有平台差异时在目标平台验证。怀疑本机安装配置掩盖了问题时，用下文的 `check:reproduce-ci` 复现干净安装。

### 提交闸门

运行 `git config core.hooksPath .githooks` 启用钩子。`pre-commit` 检查暂存区注释、改动包的内核基线和源码台账。`commit-msg` 检查提交标题。两者直接调用 `scripts/check/` 的入口，提交时跳过安装、构建和包级测试。仅在需要跳过一次时使用 `SKIP_CHECK=1 git commit ...`。

手动检查暂存内容用 `npm run check:pre-commit`。标题可先用 `printf '%s\n' 'chore: 摘要' | npm run check:commit-msg -- /dev/stdin` 验证。多行消息把拟用的消息文件传给 `npm run check:commit-msg -- <文件>`，再用同一份文件提交。

注释检查对比暂存内容和上一次提交。旧注释可以原样保留或删减，Git 识别的文件重命名会带上该文件的旧注释。新增内容及复制旧注释会被拦下。用 `node scripts/check/comments.mjs --inventory` 盘点存量，重要取舍写进 `docs/adr/`。检查覆盖现役自有代码，JS、TS 和 YAML 解析借用 `plugins/dsh-model-submenu` 的依赖，可在该包目录运行 `pnpm install --frozen-lockfile`。Python 解析用 `python3`。

改钩子后，在隔离副本启用 `.githooks` 并实际提交，验证有效内容能通过，错误能挡住。

### 仓库级 check 与 CI

[检查入口](../../scripts/check/check.mjs)统一选择范围和执行顺序。根目录运行 `npm run check`，使用各包已装依赖跑全量。可通过 `npm run check -- --packages <包目录[,包目录]>` 指定包，或用 `--ledger-only` 只跑仓库检查。需要冻结安装时加 `--install`。机器读取结果用 `npm run --silent check -- --json`。

[CI](../../.github/workflows/check.yml)只执行 `npm run check`。脚本读取 GitHub 事件，PR 总是运行仓库检查，再按改动选包。合并或直接推送到 `main` 后，运行全部现役包的检查。两种事件都以其比较提交执行注释检查，并冻结安装需要的包依赖。

共享脚本、工作流和无法归属的改动触发全部包检查。根 README、规则文档、详情页及配图、配图生成脚本和只改插件版本号的变化可跳过包测试。范围定义见 [check-scope.mjs](../../scripts/check/check-scope.mjs)。真装载、开发软链和运行内核的 preset 抄本比对在装有 DSH 的机器上验证。

**每个包的 `pnpm-workspace.yaml` 是安装契约的一部分，别当本机偏好**。pnpm 11 起有两条默认安全策略，干净环境（CI 就是这样）一定生效：拒绝安装发布不满 24 小时的包，并拒绝执行未登记的依赖构建脚本。本仓库刻意跟随内核的 alpha 版本线——升版当天就要装——所以这两条一定撞上，表现是 CI 的 `install` 一步红、而本机全绿。两处各治一半，缺一不可：

```yaml
minimumReleaseAgeExclude:
  - "@deepseek-ai/*"
allowBuilds:
  esbuild: true
```

前半条按包名放行内核版本线（写成别的 scope 不生效）；后半条给构建链（`esbuild`，有 `lightningcss` / `tsdown` 的包照加）放行构建脚本。`packageManager` 一并写进 `package.json` 钉住 pnpm 版本，否则 corepack 会在没钉的包里解析到另一个版本，同一份策略又要重踩一遍。`tools/new-plugin.mjs` 生成的骨架已带这两处。适用范围按包的依赖声明判定：有依赖的包必须有这份文件；没有依赖构建脚本的包只写版本线放行项；零依赖的包不建这份文件（`dsh-baseline.mjs` 对它们连 `pnpm install` 都跳过）。

**本机绿不等于 CI 绿**：pnpm 的用户级配置（macOS 上是 `~/Library/Preferences/pnpm/config.yaml`）若把 `minimumReleaseAge` 设成 0、或开了 `dangerouslyAllowAllBuilds`，本机就绕过了这两条策略，复现 CI 必须换一份干净 home：

```bash
HOME=./tmp/ci-home COREPACK_HOME=./tmp/ci-home/corepack corepack pnpm install --frozen-lockfile
```

`npm run check:reproduce-ci` 用干净 HOME 和 corepack 全量复现，需联网。CI 失败或改动了安装契约（依赖声明、lock、`pnpm-workspace.yaml` 的放行项、`packageManager`）时用它。安装声明由 [台账判据 12](#台账判据) 检查。

### 类型检查

包带不带 `typecheck` 由它自己决定，带上就进 `check`。**带 `build` + `src/` 的包默认带上**：源码在那里被构建，类型信息可查；`tsc` 在包的 `devDependencies` 里。脚本具体怎么写由各包自己定：单份源码是一句 `tsc -p tsconfig.json --noEmit`，两半边各一份配置就分两条 `tsc`，差别只在 `--pretty false` 这类开关。

两类例外，各自成立的理由不同：

- **手写源码形态**（`lib/` 直接发布、没有 `build` 和 `src/`）：不补。为一件百来行的事拉进 `typescript` 与其类型依赖不划算，类型闸门该由它的 `smoke-host.mjs` 这类自检承担。
- **纯 JS 不等于不需要闸门**：`allowJs: true` + `checkJs: true` 后 `tsc` 照样看实现（只读 `.d.ts` 不看 `.js` 是没开这两项的结果）。纯 JS 模块接进来时冒的错基本是**类型信息缺口**（JSDoc 没铺满、`isRecord` 这类判定函数没写成类型谓词），不是代码的错；`plugins/dsh-matt-plus` 的存量 JS 模块（`src/form-model.js` 等）是这类样本，包内新代码写 TypeScript。

首次接入的债要**先量清再消**：跑出完整清单、按错因分类贴回该包的票，再决定消哪些、哪些用写明理由的 `@ts-expect-error` 收口；不要在没看过清单的情况下直接接进 `check`，那会让 `check` 立刻变红。范围默认只放 `src`（含 `allowJs` 下的 `.js`/`.jsx`）；`scripts/*.mjs` 纳不纳入是各自包的单独立项。
