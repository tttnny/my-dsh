# @lynn123411/dsh-kimi-cu

把本机装的 KimiCU（macOS / Windows）接进 DSH：它的 MCP 服务变成模型可以直接调用的 `mcp__kimi-cu__*` 工具，随包带一份操作桌面的 `kimi-cu` 技能；插件页还会检测 KimiCU 是否装好、给出对应平台的官方安装命令，并在装好之后把 KimiCU 更新到最新。

## 概述

- **读写本机界面**：macOS 通过 CodeAct 操作桌面应用，默认在后台执行，不移动真实指针；Windows 使用前台真实输入，会短暂占用鼠标键盘。
- **安装检测与引导**：插件页详情页的状态卡显示安装、权限与 MCP 连接状态，给出当前平台的官方安装命令、复制按钮与重新检测；模型也可以用 `kimi_cu_status` 工具查同样的状态。
- **一键更新**：卡片读 KimiCU 官方的更新清单，有新版时按钮显示「更新到 x.y.z」；点一下由 KimiCU 自己的 `upgrade` 通道下载、校验签名并替换安装，过程中显示阶段文字，完成后就地更新版本号并重连 MCP。
- **随包带操作技能**：macOS 优先复用已有窗口，用控件树定位后执行后台操作，按需截图。Windows 使用独立的前台操作流程。

## 安装与开关

```bash
dsh plugin --profile web add @lynn123411/dsh-kimi-cu
```

这条命令把包名写进 profile 的 `dependencies` 与 `dsh.profile.bundles`，包内 `cordis.patch.yml` 随之并入层栈。首次使用前要先装 KimiCU 本身：装好插件后打开插件页的详情页，状态卡会给出当前平台的官方安装命令。

开关在插件页「已安装插件」里本插件那一行的右侧：关掉后 `mcp__kimi-cu__*` 工具与随包技能一起消失，重新打开时重新探测并注册。

装好 KimiCU 后，在插件详情页点「重新检测」。探测通过且桌面槽位可用时，插件会建立 MCP 连接。

## 配置

本插件没有可调字段，插件页详情页上的状态卡就是它的配置界面：注册在 `plugins.bundle.config`，key 是包名，因此不占设置页。

卡片是「标签 | 内容 | 动作」的三列行：

| 行 | 内容 | 动作 |
| --- | --- | --- |
| 状态 | 安装与连接状态、故障信息、安装位置附注 | 「重新检测」刷新本机检查并尝试补连 |
| 版本 | 探测到的 KimiCU 版本号 | — |
| 路径 | 探测到的可执行文件路径 | — |
| 更新 | 清单比对结果、已确认的更新阶段或查询状态；更新失败时显示原因与原始输出 | 「检查更新」/「更新到 x.y.z」/「已是最新」/「更新中」/「重试查询」 |
| 文档 | — | 官方文档链接 |

点「重新检测」后，「检查明细」显示安装、MCP 启动入口、连接状态和参与判定的 `doctor` 检查项。展开「排查详情」可查看单独的 MCP 启动路径和 macOS 检测进程的诊断项。确实未安装、检测到旧安装目录或启动文件缺失时会给出安装或升级步骤。Windows 启动路径配置错误时会提示修正环境变量。平台不受支持时卡片会说明原因。

## 实现

### 装配：三行都在根层

`cordis.patch.yml` 只有一层 `insert`，三行都在根层，profile 里每个 preset 的 agent 都能看到这批工具与这个技能：

| 行 id | 挂的包 | 作用 |
| --- | --- | --- |
| `dsh-kimi-cu` | 本包 | 宿主半边（`kimi_cu_status` 工具、状态与更新两条 `/api` 路由、MCP 注册）与浏览器半边（插件页状态卡） |
| `skill-kimi-cu-macos` | `@deepseek-ai/dsh-skill-filesystem` | 只扫本包 `skills/macos`，平台守卫关掉非 macOS |
| `skill-kimi-cu-windows` | `@deepseek-ai/dsh-skill-filesystem` | 只扫本包 `skills/windows`，平台守卫关掉非 Windows |

MCP 连接不占 patch 行：宿主半边探测到可执行文件之后调用 `mcpManager.register('kimi-cu', …)`，命令与参数取自同一次探测，状态卡、`kimi_cu_status` 与真正的连接读的是同一份结果。管理器缺失时 `ctx.inject(['mcpManager'])` 整块不激活，插件其余部分照常加载，只是没有 `mcp__kimi-cu__*` 工具。

### 检测

宿主半边在 `src/server/`：

- `resolve.ts`：纯函数，解析安装位置、MCP 命令与安装计划；不受支持的平台给出 `mcp: null`。
- `doctor.ts`：执行 `kimi-cu doctor`，结合退出状态和检查项判定通过、失败或无法确认。macOS 用服务检查项判定，调用进程的结果单独报告。Windows 解析 `version=` 和 `mcp=`。
- `status.ts`：把上面两样合成 `KimiCuStatus`，缓存 10 秒。并发调用共用探测，`refresh` 绕过缓存。升级验收会等一次在安装替换之后开始的探测。

Windows 优先使用 `KIMI_CU_WINDOWS_EXE` 启动。覆盖路径无效时仍会尝试发现默认安装，MCP 等路径修正后才能启动。缺少 `LOCALAPPDATA` 时跳过默认目录检查。只发现旧目录时引导升级。

`doctor` 报告服务与调用者上下文的检查；服务不可达时可用 `xpc-ping` 进一步诊断（见随包 macOS 技能）。

### 更新链路

- `update.ts`：清单解析、按数字段比版本、`==>` 行映射阶段、失败分类，以及带单飞锁的更新器。
- `update-runtime.ts`：读清单（5 秒超时）与跑 `upgrade` 子进程并逐行回调。
- `update-router.ts`：`GET /api/dsh-kimi-cu/update` 返回检查结果，带 `status=1` 时返回宿主持有的最近操作状态，`POST` 返回 NDJSON 事件流。

macOS 与 Windows 各有一份更新清单，版本号互不可比。页面打开时静默读一次清单（与本地检测解耦），只用来决定按钮文案；点按钮时服务端重新比对，已是最新就直接返回。

- **命令**：macOS 跑 `kimi-cu upgrade`（不带版本号，让 KimiCU 自己判断）；Windows 的 `upgrade` 必须带目标版本，所以传清单里的版本号。
- **清单读不到**：macOS 照常跑，交给 KimiCU 判断；Windows 报网络错误，不执行。
- **阶段**：`==>` 开头的行映射成「正在下载／校验／替换／重连」，认不出的行保持上一个阶段。
- **失败分类**：只看错误行（跳过 `==>` 与 `✓` 进度行），分网络、校验失败、权限不足、已有升级在跑、超时五类，另有 unknown 兜底。
- **单飞锁与超时**：同一时刻只允许一次更新；5 分钟超时只放弃等待，不 kill 子进程，锁留到它退出、检测与必要的重连结束。
- **断流**：页面查询宿主持有的操作状态。连续查询失败时显示「暂时无法确认更新状态」，按 2、4、8、16 秒间隔重试，之后停止自动查询。「重试查询」只读取操作状态。宿主确认任务仍在运行时，卡片恢复显示当前阶段。宿主进程重启后会丢失此前的操作状态。
- **版本与重连**：确认已装入目标版本或更新版本后，通过 `mcpManager.restart('kimi-cu')` 重建仍在注册的连接。启动命令变更或旧注册已撤回时重新注册。管理器报告已连接后，卡片才确认重连成功。

安装不执行、更新却执行，是因为两者要的权限不同：安装器要用户在系统设置里授予辅助功能与屏幕录制，后台执行拿不到；更新走 KimiCU 自带的 `upgrade`，下载、校验、替换、回滚都由它完成，不需要交互式密码。

### 桌面操作独占槽位

本机检查通过、MCP 启动文件存在且管理器可用时，插件会注册 MCP 连接。重检超时或输出不完整时，保留现有连接并报告本次无法确认。如果宿主提供 `computerUse` 服务，插件会先调用 `computerUse.register()` 为 `kimi-cu` 占用桌面操作槽位。自定义宿主组合可以省略 `computerUse`，此时 KimiCU 仍由 MCP 管理器接入，连接没有 `computerUse` 提供的独占保护。槽位冲突会显示占用方。MCP 注册或连接终态失败时撤回注册并释放槽位，后续可重新检测补连。管理器报告清理未完成时，保留槽位至宿主停止，避免旧连接和新后端同时控制桌面。

### 技能按平台分两条

两份技能的工具面与操作语义不同：macOS 使用 CodeAct 的 `js` / `js_reset` 和 AX 树，Windows 使用直接工具、前台真实输入和 UIA 树。各平台分别扫描对应目录，技能名都叫 `kimi-cu`；实际工具以已连接服务的 schema 为准。

macOS 由宿主注册技能提供者。首次读取技能时从官方 CDN 取得固定版本插件包，验证 SHA-256，在本机组合官方通用说明与 DSH 的绑定、预览和接入流程。组合时剔除官方正文的浏览器网页与 WebBridge 章节，组合结果若仍含浏览器 API 提及则整体回退到随包技能，本包技能只覆盖桌面应用。官方包不可用时，加载随包的自有 macOS 技能。Windows 由 bundle patch 通过 `dsh-skill-filesystem` 加载，路径以已解析的包目录为准。

### 工具调用上限与连接数

注册给管理器的条目把单次工具调用上限设成 5 分钟；超时会被客户端取消，长任务应拆成可验证的步骤。macOS 的官方启动脚本检查系统和 App 版本，App 低于脚本要求时可能自动升级。

宿主只起一个 KimiCU MCP 连接，所有 session 共用。macOS 的持久 JS 会话和观察状态也随连接共享；多个 session 应错开操作，重新观察后再使用目标标识。

## 模型体验

`kimi_cu_status` 的模型侧描述：

> Check whether KimiCU (Kimi Computer Use) is installed and ready on this machine, and get the platform-specific install or repair steps. Call this when the mcp__kimi-cu__* tools are missing or a KimiCU call fails with a connection error.

`refresh` 是布尔参数。启用时绕过缓存重新检测，并尝试补连。工具返回 JSON，含平台、安装与版本信息、`doctor` 结果、MCP 命令与实时状态、安装计划。

MCP 工具在模型侧的名字是 `mcp__kimi-cu__<name>`（例如 macOS 的 `mcp__kimi-cu__js`，或 Windows 的 `mcp__kimi-cu__list_apps`）。随包技能说明这些工具的用法与边界，并要求在 `mcp__kimi-cu__*` 缺失或连接失败时先调 `kimi_cu_status`，把安装或修复步骤转告用户，不要在缺装时假装能操作。

## 限制

- **macOS 后台操作不移动真实指针**：`app.click`、`app.drag` 默认走后台注入，不能验证原生悬停路径或窗口拖动区命中；这类验收用系统级输入，先取得用户同意，结束后恢复指针与窗口状态。
- **结果以回读为准**：`ok` 只代表投递；`user_intervened:true` 表示真实光标移动，不能把投递当验证成功。
- **macOS 窗口级快捷键需要 key window**：后台应用没有 key window 时，`cmd+w` 等快捷键失败；改用 AX 控件动作，或先取得前台授权。
- **只覆盖桌面应用**：本包提供本机桌面应用的观察与操作（定位窗口、读取界面、截图、操作控件）；网页标签页控制不在本包范围内。本包只接入 KimiCU 的桌面操作入口，其可用性取决于本机 KimiCU 服务与系统权限，与上游 Browser Use 的连接状态无关。
- **macOS CodeAct 的 JS 内核受 TCC 限制**：写 Desktop、仓库等受保护路径可能 EPERM；证据由 DSH 的文件工具落盘。
- **桌面操作是独占能力**：槽位被其他后端占用时会显示冲突。对方释放后，可点「重新检测」补连。
- **一条连接服务所有 session**：macOS 的持久 JS 变量、句柄和 reset 在会话间共享，`scope:"cell"` 也能读取已有持久变量；多个 session 必须错开操作，无法保证会话隔离。
- **服务权限诊断**：服务不可达时使用 `xpc-ping` 检查后台 Service 的状态与权限。
- **安装与升级**：首次安装由用户执行安装命令；macOS 官方启动脚本在 App 版本过低时可能自动执行升级。系统权限由用户授予。
- **更新超时只放弃等待**：5 分钟到点后子进程可能仍在跑，页面继续显示操作状态。
- **平台不受支持时不连**：卡片说明一句，不注册 MCP，模型看不到 `mcp__kimi-cu__*`。
- **Windows 使用前台真实输入**：会短暂占用鼠标键盘；具体工具以已连接服务的 schema 为准。
- **技能目录按包名解析**：bundle patch 里不能写相对路径。

## 验证

```sh
cd plugins/dsh-kimi-cu && pnpm check
```

`check` 链上每一步：

- `typecheck`：`src` 的类型闸门。
- `smoke-host.mjs`：真 cordis + 真 `ToolRuntime`，断言插件名与 `inject`、`kimi_cu_status` 的注册与执行、返回的状态形状、两条 `/api` 路由路径，以及 patch 的装配行。
- `smoke-client.mjs`：按 Web shell 的方式装载浏览器 bundle，断言包 id 自注册、`inject` 与真正读的服务一致、字典键集中英对齐、状态卡注册在 `plugins.bundle.config` 且 key 是包名，以及未声明服务的读取会抛。
- `test-exclusivity.mjs`：用可注入的 `fakeDetect` 验独占槽位（没有 `computerUse` 时照常注册、槽位空着时先占位再注册、被别的后端占着时不注册也不顶掉、占位后别人再注册被拒），不读真探测器。
- `test-status.mjs`：检测的纯逻辑（缓存与单飞、`refresh` 绕过缓存、两平台的路径公式、覆盖值与旧目录的附注）。
- `test-update.mjs`：更新链路（清单解析、版本比较、阶段映射、失败分类、单飞锁与超时），以及真实 Connection 对匿名、普通认证与 owner 请求的准入。
- `test-card.mjs`：用真 react 把状态卡画进 jsdom（四种状态、安装块、检查项、更新按钮的四种文案、失败与原始输出）。
- `test-skill.mjs`：技能拼接（官方正文的浏览器章节被剔除、桌面章节保留）与双平台随包技能不含浏览器指导。
- `assert:lib-untracked.mjs`：`lib/` 是构建产物镜像，不入 git。
- `check-bundle.mjs`：用 Include 解析 YAML 与 `!!js`，核对插件入口、Windows 技能行、平台守卫和技能目录。本机已装内核时也调用真实的 `Config` schema。
- `tools/probes/preset-skills.mjs` 各跑一次 `skills/macos` 与 `skills/windows`：随包技能能被内核的技能发现机制找到。

浏览器里打开插件详情页，确认卡片与当前安装、权限和 MCP 状态一致，并验证「重新检测」能更新状态。宿主装载由 `node tools/host-smoke.mjs` 验证。

## 上游

- KimiCU（Kimi Computer Use）由 Moonshot AI 提供，许可 `Proprietary`。本包接入本机安装的 KimiCU MCP 服务和官方更新通道。Windows 技能按 Windows 工具面在本仓库维护。
- macOS 技能引用 Moonshot AI 的 [KimiCU 0.7.8 官方插件包](https://cdn.kimi.com/kimi-computer-use/0.7.8/kimi-cu-plugin.zip) 中的 `skills/kimi-cu/SKILL.md`。官方正文首次调用时由本机向官方 CDN 获取。npm 包携带自有适配和备用技能，说明如何复用已有窗口、后台操作和触发原生预览，以及 DSH 的工具名、共享 JS 会话和接入排障流程。
- macOS 使用 App 内的官方 `Contents/Resources/kimi-cu-mcp` 启动 CodeAct；Windows 使用 `kimi-cu.exe mcp`。实际工具取决于安装的服务版本。
- 安装命令与更新清单：macOS `https://cdn.kimi.com/kimi-computer-use/latest/setup_macos.sh`、`https://cdn.kimi.com/kimi-computer-use/latest/version.json`；Windows `https://cdn.kimi.com/kimi-computer-use-windows/latest/setup_windows.ps1`、`https://cdn.kimi.com/kimi-computer-use-windows/latest/version.json`。
- 上游文档：`https://www.kimi.com/code/docs/kimi-code-cli/customization/plugins.html`（英文版在 `/en/` 下同名路径）。
