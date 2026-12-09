# 插件（`plugins/dsh-<name>/`）

## 按分支取细则

| 这一步在做什么 | 细则 |
| --- | --- |
| 建或校验开发软链、核对新构建 | [开发副本](./dev-copy.md) |
| 接入或排查插件浏览器半边 | [客户端接线](./client-wiring.md) |
| 增改插件配置表单 | [配置页](./plugin-config-page.md) |
| 改插件界面、验收交互 | [插件界面](./plugin-ui.md) |
| 做详情配图 | [详情配图](./plugin-preview.md) |
| 自建 LLM 适配器的 usage 映射 | [Usage 映射](./llm-adapter.md) |
| DSH 升版后更新本仓包 | [内核升版](./kernel-upgrade.md) |
| 发布、打包或退役 | [发版与退役](./release.md) |

## 目录与包名

一个插件一个目录，目录名 `dsh-<name>`，npm 包名 `@lynn123411/dsh-<name>`，以 bundle 发布。新建用 [`new-plugin.mjs`](../../tools/new-plugin.mjs)，并在[根 README](./to-readme.md)登记。

## 许可

各包许可用 `package.json` 的 `license` 字段声明，仓库根与包目录顶层沿用这一处声明。随包复制的第三方内容保留其许可文件。

## 插件 README

包内长文档统一写在 `README.md`，沿用[主动汇报插件](../../plugins/dsh-notify-user/README.md)的七节标题与顺序。带第三方内容时，在末尾的「上游」集中记录来源、取用的产物、许可与本地改动。正文写当前行为，「验证」写运行方法和对应断言。

## 版本与依赖

- `engines.dsh` 用 `>=<目标内核>`，日常以运行中的 DSH 为目标。同包的 `@deepseek-ai/dsh-*` peer 和 dev 依赖用同一个范围。Cordis 与 Schemastery 的依赖范围跟随目标内核。
- 同步包的锁文件和仍适用的内核版本字面量。第三方原文按上游维护。批量更新按[内核升版](./kernel-upgrade.md)执行。

## 宿主契约

- 直接读 patch 的自检用目标 Loader 或 Include 的解析入口，覆盖 `!!js` 与 group。涉及实际装配时做组合解析和真装载验证。
- Host HTTP 路由默认要求认证，写入校验 owner。验证匿名、非 owner、owner，以及请求被拒时业务回调未执行。样例见[试判路由的宿主测试](../../plugins/dsh-subagent-judge-dispatch/scripts/smoke-host.mjs)。

## 验证

改动包在其目录运行包级检查，跨包和文档按[仓库级 check](#仓库级-check-与-ci)选范围。文档描述工具字段或描述的数量时，明确对应的工具名，并以构建后实际注册的定义为验收依据。

### 台账判据

编号和检查范围以[台账脚本](../../scripts/check/assert-ledger.mjs)为准。修改仓库约定时同步相应判据。

### 证明断言有牙齿（变异测试）

新增或翻转断言后，用旧行为或反例证明它会失败。用 [`mutate.mjs`](../../tools/mutate.mjs) 或唯一锚点改动，测试读构建产物时先重建。结束后恢复变异并核对工作区和产物。

### 自检不能依赖跑它的那台机器

自检用可注入的探测结果覆盖平台分支。有真实平台差异时在目标平台补验。

### 提交闸门

提交走 `.githooks`，钩子仅做暂存区、内核基线、源码台账和标题检查。工作树先按[开发副本](./dev-copy.md#工作树)补依赖软链，否则注释检查跑不起来，`SKIP_CHECK=1` 就成了唯一出路。确需跳过一次时用 `SKIP_CHECK=1`。改钩子后在隔离副本实际提交，分别验证放行和拦截。

现役自有代码的存量注释可保留或删减。新增注释和复制旧注释由门禁拦截，重要取舍记入 `docs/adr/`。

### 仓库级 check 与 CI

根目录用 `npm run check`。检查范围查[实现](../../scripts/check/check-scope.mjs)，命令参数见[工具索引](../../tools/README.md)。真装载、开发软链和运行内核的 preset 抄本比对在装有 DSH 的机器上验证。

有依赖的包用 `packageManager` 固定本仓统一的 pnpm 版本，用 `pnpm-workspace.yaml` 放行 `@deepseek-ai/*` 的发布年龄并逐个批准所需的构建脚本。零依赖包省去 workspace 声明。改动安装契约或复查 CI 安装失败时，用 `npm run check:reproduce-ci` 验证干净环境。

### 类型检查

有 `build` 和 `src/` 的包默认把源码类型检查纳入 `check`。直接发布手写 `lib/` 的包用现有冒烟测试。给存量包接入类型检查前先盘点错误，明确修复范围和有理由的例外。
