# 插件（`plugins/dsh-<name>/`）

插件范围的前门。

## 目录与包名

一个插件一个目录：目录名 `dsh-<name>`，npm 包名 `@lynn123411/dsh-<name>`，目录内含 `README.md`。发布形态是 **bundle 包**：`package.json` 声明 `dsh.bundle.patch`，安装时包名自动登记进 profile 的 `dsh.profile.bundles`；形态标在根 `README.md` 的「说明」列。

新建插件用 `node tools/new-plugin.mjs dsh-<name>`（`--host-only` 只铺宿主半边）：它按当前内核基线生成 package.json、tsconfig、build.mjs、`cordis.patch.yml`、两半边的自检骨架、README（七节）、`docs/` 下的详情文档与占位配图、locale 与图标，生成即 `pnpm check` 绿；收尾只有两步（根 README 加一行、改 `src/` 里的 TODO），它会把这两步打出来。

## 许可

各包自己的许可由 `package.json` 的 `license` 字段声明，仓库根与各包目录顶层不另附许可文书；vendored 内容保留其随附许可。根 `README.md`「许可证」段的措辞随本条（版式见 [to-readme.md](./to-readme.md)）。

## 插件 README

正文固定七节（范例 `plugins/dsh-notify-user/README.md`），顺序与名称都不改：一级标题 `# @lynn123411/dsh-<name>` 下面先用一段话概括这个插件是什么，然后依次是 `## 概述`、`## 安装与开关`、`## 配置`、`## 实现`、`## 模型体验`、`## 限制`、`## 验证`。随包带第三方内容的包（vendored 技能、上游产物）在 `## 验证` 之后另加一节 `## 上游`，写清来源地址、取的是哪一份产物、许可与本地改动；没有第三方内容的包不写这一节。README 是包的唯一长文档：装配形态、配置项、实现细节、验证清单都写在这里，不再另设 `DETAILS.md`。

插件页的详情文档是另一份：`docs/DETAIL.md` 与 `docs/DETAIL.zh.md` 各一行图，配图放同目录的 `docs/preview.svg` 与 `docs/preview.zh.svg`；`locale/<语言>.json` 的 `meta.detail` 指向它，`files` 带 `docs`。文件成对与图片形态由 `node tools/assert-detail.mjs` 检查；配图怎么选材（画效果，不画页面下方已有的配置卡）、怎么取真实界面、怎么量数值、怎么比对，见 [plugin-preview.md](./plugin-preview.md)。

只写现状：每条都是当前行为，不写本包的版本号与变更叙事（形态标在根 `README.md` 表格）。上游来源集中写在 `## 上游`，不散落到其余各节；上游的版本号只在这一节里出现。实测记录不进文档，验证一节只写怎么验、由哪条断言守着。

## 版本与依赖

- `engines.dsh` 写**大于等于当前版本**的 SemVer 范围（`>=` + 当前 DSH 版本），不写精确版本；当前版本以运行中的 DSH 为准，本文件不复述具体号。
- 所有 `@deepseek-ai/dsh-*` 的 `peerDependencies` / `devDependencies` 与 `engines.dsh` 写**同一个**范围字符串；改完跑 `pnpm install --lockfile-only` 同步 lock 的 importers 段。
- `@deepseek-ai/cordis` 与 `@deepseek-ai/schemastery` 各自跟随目标内核声明。同一 `engines.dsh` 下界的包使用相同区间。用 `node tools/dsh-baseline.mjs --check` 查整仓偏差，阶段升版用 `--only` 核对实际改动的包。
- **内核升版后的批量跟随**：`node tools/dsh-baseline.mjs --write` 一次改齐全部包的上面三处（目标值从运行中内核读，没有运行实例时取最近启动的实例；有依赖声明的包改完跑 `pnpm install`，没有依赖的包跳过安装并删掉空 lock）；`--bump patch` 顺带升版本号。哪一处漂了由 `node tools/assert-ledger.mjs` 抓，落盘前可以先跑一次 `dsh-baseline.mjs --check` 看齐没齐。
- **手工写死的内核版本也要跟**：包内自检脚本的断言与注释、`README.md` 等文档、patch 中写到的内核版本，必须与本包 `engines.dsh` 中 `>=` 后的版本号一致。历史实测记录不进文档，`skills/`、`upstream/` 的 vendored 内容保留原文。
- **字面量检查范围**：`assert-ledger.mjs` 判据 10 扫描包目录内的 `.md`、`.yml` / `.yaml` 与 `.mjs` / `.js` / `.ts` / `.tsx` / `.jsx`。脚本只查同一行含「内核 / dsh / engines」语境词的版本号，文档与 YAML 直接扫描，README 的 `## 上游` 一节除外（记的是上游产物的版本）；以 `DETAILS` 开头的文件及 `skills/`、`upstream/`、`lib/`、`dist/`、`tmp/` 等目录跳过。完整范围与匹配规则见[判据实现](../../tools/assert-ledger.mjs)。
- 兄弟 preset 的同一规则见 [presets.md](./presets.md)「版本与依赖」。
- **一次完整跟随**（先看宿主变动、再 preset、再 plugins、最后按 CI 重跑）见 [kernel-upgrade.md](./kernel-upgrade.md)；这一节只写声明怎么改。

## 宿主契约

版本范围声明与兼容验证分别核对。按插件实际调用的工具、服务、事件、slot 与数据契约查目标版，流程见 [内核升版](./kernel-upgrade.md)。Host 或 bundle patch 涉及 Loader 条目时，按 [preset 规则](./presets.md) 的「YAML 与 Loader 校验」验组合与真装载。直接读 patch 的自检使用目标 Loader 或 Include 的解析入口，覆盖 `!!js` 和 group 条目。

Host HTTP 路由默认要求认证。直接注册到 Web Server 的路由使用传入的 Peer 判定访问权限，写操作核对 owner。测试覆盖已认证请求和匿名请求。Web 入口通过 `webserver/entry-url` 组装，Token Provider 负责登录交换。

使用 `ctx.connection.fetch.register` 注册精确路径时，Connection 的 `/api` 入口要求认证，共享处理器做 owner 校验，通过后调用 `fetch(Request)`。参考[试判路由的宿主测试](../../plugins/dsh-subagent-judge-dispatch/scripts/smoke-host.mjs)，覆盖匿名 401、非 owner 403、owner 执行，以及拒绝请求时业务回调未执行。

## 配置界面

插件的配置界面住在宿主「插件」页，**不占设置页**：注册进 `plugins.bundle.config`。形态、key 约定、注册写法与静默失败见 [plugin-config-page.md](./plugin-config-page.md)。

## 验证

改完在**所在包目录**跑 `pnpm check`：各包自己拼的构建 / 类型 / 测试 / 产物门禁链。漏了 `check` 的包以它自己 `scripts` 里的那几条为准。新克隆的仓库先在该包目录 `pnpm install`（仓库根从不装依赖）：缺 `node_modules` 时 `check.mjs` 回退出码 2，那是「没跑起来」，不是「检查不通过」。发布时是否重建产物，见 [release.md](./release.md)「产物与清单」的 `prepack` 规则。

**内核基线**由 `node tools/dsh-baseline.mjs --check` 比较在用内核与全部包声明，是提交闸门的第 0 道检查；它与台账的分工、读不到内核时的处理见 [.githooks/pre-commit](../../.githooks/pre-commit) 头部。

跨文件一致性由 `node tools/assert-ledger.mjs` 检查，判据与编号见[脚本头部](../../tools/assert-ledger.mjs)。改工具 schema 时，同步 `README.md` 中写死的字段数与描述条数；数字以实际注册的工具定义为准。

**仓库级一次跑齐**：`node tools/check.mjs` 检查台账、详情文档与配图、仓库工具自检、各包自己的 `check`，最后检查产物新鲜度。CI（[.github/workflows/check.yml](../../.github/workflows/check.yml)）跑的就是它。它不替你在包的目录里 `pnpm install`——缺依赖会明说并回退出码 2，别把「没跑」当成「通过」。

### 证明断言有牙齿（变异测试）

新增或翻转断言后，把被测行为**改回旧写法**再跑一次，确认那条断言真的 FAIL。默认写的断言很容易恒为真，绿灯不等于守着东西。

几条会让变异测试骗到自己的坑，都是本仓库实测过的：

- **先确认断言脚本打的是 `src/` 还是构建产物**：`dsh-chat-translate` 的 `scripts/test-client-wiring.mjs` 与 `scripts/test-render.mjs`（后者经 `tools/lib/dom-harness.mjs`）读 `lib/client.js`，改完 `src/` 必须先 `pnpm build` 再跑，否则测的还是旧产物——变异后忘了重建，会得到一条假的「断言没抓住」。`dsh-grilling-form` 用 `pnpm test` 自己先构建一次来消除这个前提；`dsh-chat-translate` 的其余脚本与 `dsh-subagent-judge-dispatch` 的决策测试直接打 `src/`。照抄邻居前先看它 `import` 的是哪一边。
  `node tools/assert-artifacts.mjs` 比较 `src/` 与 `lib/` 各自最新文件的修改时间，源码较新或 `lib/` 为空时以退出码 1 报错；任一目录不存在，或 `lib/` 含被 git 跟踪的文件时跳过。这是时间粗检，不能替代 `build`、逐文件镜像核对与发布清单检查（见 [release.md](./release.md)「产物与清单」）。它在提交闸门与仓库级 `check` 中放在包检查之后。**只跑单个读产物的脚本**时不经过这道检查，改完 `src/` 后先在包目录 `pnpm build`。
- **使用变异工具**：`node tools/mutate.mjs` 要求 `--from` 恰好命中一处，默认还原并核对内容；未提交与未跟踪的文件也能使用。参数与还原策略见[脚本头部](../../tools/mutate.mjs)。
- **探针的锚点要唯一**：往源码里塞临时探针时，别拿 `str.replace(x, y, 1)` 打在「文件里第一个 `  return (`」这类到处都有的形状上——它会插进另一个函数，报出来的还是 `Invalid hook call` 这种看不懂的错。锚点带上上下文，或改用 `git apply` 的补丁。
- **收尾核对 `git status --short`**：与变异前的工作区状态比较，确认没有留下变异或引入任务外改动，原有未提交内容仍在。多数包的 `pnpm check` 会重写已被 `.gitignore` 忽略的 `lib/`，这些构建产物不进 `git status`。

### 自检不能依赖跑它的那台机器

`process.platform`、真实探测器、`/Applications` 路径这类宿主事实，会让同一份断言在 macOS 与 CI 的 ubuntu 上给出不同结果：本机绿、CI 红，而那时已经推上去了。

- **要验平台分支，把探测结果做成可注入的替身**，不要在断言里读真环境。样本：`plugins/dsh-kimi-cu/scripts/test-exclusivity.mjs` 的 `fakeDetect`——真探测器在 Linux 上给 `mcp: null`，注册那条链根本跑不到。
- **拿不准会不会只在 macOS 上过时，推之前跑一次** `node tools/ci-check.mjs`：它按 CI 的方式在干净 HOME 里装依赖并跑 `check`。

### 提交闸门

提交闸门的检查顺序、触发路径、缺 `check` 脚本时的处理、安装与跳过方法，以 [.githooks/pre-commit](../../.githooks/pre-commit) 头部为准。

提交前先预检拟用信息，再执行 `git commit`。单行用 `printf '%s\n' 'chore: 摘要' | .githooks/commit-msg /dev/stdin`。使用 `git commit -F` 时把同一个消息文件传给 [.githooks/commit-msg](../../.githooks/commit-msg)。

闸门自己坏了代价最大，改完必须验收一次：走一次**真实提交**，成功路径打出 `pre-commit: 通过（<包名>）`；再确认它真的装着——`git config --get core.hooksPath` 应回 `.githooks`（这条配置不进版本库，新克隆默认没有闸门）。`SKIP_CHECK=1` 只在确实跑不了时用；「检查全过的提交反而被钩子拦住」是钩子自己的 bug，去修钩子。

### 仓库级 check 与 CI（`tools/check.mjs`、`.github/workflows/check.yml`）

`check` 工作流在每个 PR 和每次推送 `main` 时运行，任务名称固定为 `check`。包、仓库工具或工作流改动由 `node tools/install-dependencies.mjs` 逐包冻结安装，再跑完整检查。其他改动运行 `node tools/check.mjs --ledger-only`，查台账、详情文档与配图以及产物新鲜度。无法取得比较基准时跑全量。
三件事它做不到，别把它读成「全绿就没问题」：它不装依赖（缺 node_modules 报退出码 2）；`tools/host-smoke.mjs` 这类要真内核的检查只在装了 DSH 的机器上有意义，CI 上跑不了——真装载仍要本机验收；`assert-ledger.mjs` 的判据 9（开发副本是不是软链）与判据 11（preset 抄本与运行中内核比对）都读本机的 `$DSH_HOME` 与内核，没装就跳过且退出码仍为 0，这两条不能靠 CI 兜底。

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

整段流程（干净 HOME、corepack 钉版本、逐包 install、仓库级 check）由 `node tools/ci-check.mjs` 一次跑完，它要联网。日常不用跑——`check` 与 `publish` 两个工作流在干净 runner 上跑的就是这一套；只在 CI 红了要本机复现、或改动动了安装契约（依赖声明、lock、`pnpm-workspace.yaml` 的放行项、`packageManager`）时才用它。这条安装约定由 `assert-ledger.mjs` 判据 12 守着：任何包缺 `packageManager`，或有依赖的包缺 `pnpm-workspace.yaml` 的放行项，提交时就会红。

### 类型检查

包带不带 `typecheck` 由它自己决定，带上就进 `check`。**带 `build` + `src/` 的包默认带上**：源码在那里被构建，类型信息可查；`tsc` 在包的 `devDependencies` 里。脚本具体怎么写由各包自己定：单份源码是一句 `tsc -p tsconfig.json --noEmit`，两半边各一份配置就分两条 `tsc`，差别只在 `--pretty false` 这类开关。

两类例外，各自成立的理由不同：

- **手写源码形态**（`lib/` 直接发布、没有 `build` 和 `src/`）：不补。为一件百来行的事拉进 `typescript` 与其类型依赖不划算，类型闸门该由它的 `smoke-host.mjs` 这类自检承担。
- **纯 JS 不等于不需要闸门**：`allowJs: true` + `checkJs: true` 后 `tsc` 照样看实现（只读 `.d.ts` 不看 `.js` 是没开这两项的结果）。纯 JS 包接进来时冒的错基本是**类型信息缺口**（JSDoc 没铺满、`isRecord` 这类判定函数没写成类型谓词），不是代码的错；`plugins/dsh-grilling-form` 是这类样本。

首次接入的债要**先量清再消**：跑出完整清单、按错因分类贴回该包的票，再决定消哪些、哪些用写明理由的 `@ts-expect-error` 收口；不要在没看过清单的情况下直接接进 `check`，那会让 `check` 立刻变红。范围默认只放 `src`（含 `allowJs` 下的 `.js`/`.jsx`）；`scripts/*.mjs` 纳不纳入是各自包的单独立项。

## 按分支取细则

| 这一步在做什么 | 细则 |
| --- | --- |
| 建 / 校验开发副本、问「改完多久生效」、撞 `Cannot find package` | [dev-copy.md](./dev-copy.md) |
| `npm publish`、产物与 `files` 门禁、插件退役归档 | [release.md](./release.md) |
| 查已发布版本、`npm view` 像卡住 | [release.md](./release.md)「查已发布版本」 |
| 用户反馈「刚发的包装不上」 | [release.md](./release.md)「用户反馈『刚发的包装不上』」 |
| 插件从页面消失、宿主日志无异常、组件要进浏览器 | [client-wiring.md](./client-wiring.md) |
| 配置页放哪、key 怎么拼、卡片没有入口 / 标题退回包名 | [plugin-config-page.md](./plugin-config-page.md) |
| 改插件的界面、挑宿主现成控件、要肉眼确认 | [plugin-ui.md](./plugin-ui.md) |
| 自建 LLM 适配器的 usage 映射 | [llm-adapter.md](./llm-adapter.md) |
| 建新插件骨架、内核基线跟进、宿主半边冒烟、台账、找 `dsh` 二进制 | `tools/README.md` |
