---
name: kimi-cu
description: |
  使用 KimiCU CodeAct 读取和操作本机 macOS app：查看界面或截图，点击、输入、滚动、拖拽，以及列出应用和窗口。用户需要代为操作桌面界面时使用；仅讨论或修改 app 代码时不需要。
---

# kimi-cu — macOS CodeAct GUI 操作

只通过 CodeAct MCP 的 `mcp__kimi-cu__js` / `mcp__kimi-cu__js_reset` 使用 KimiCU。`cua` 已由运行时提供，无需 import；参数细节以 `cua.help()` 和当前工具 schema 为准。默认后台操作，不移动真实光标，不自行激活应用。桌面任务使用下述 App API。控制面板的 CU 开关在现有会话中生效，无需重连 MCP。`mcp__kimi-cu__*` 工具缺失或连接失败时，先调用 `kimi_cu_status`，按返回的安装或修复步骤处理。

## 基本工作流

1. 用 `cua.listApps({ running_only: true })` 找到目标。返回值是 `{ ok, apps }`，先取出 `apps` 数组，再用 `filter` / `find` / `map`；每项包含 `name`、`bundle_id` 和 `pid`。需要未启动应用时才改为 `running_only:false`。用发现的名称、bundle id 或路径调用 `cua.getApp`，复用这个 App 句柄。
2. 默认用 `app.getState({ mode:"ax" })` 获取 AX 树；只看图用 `mode:"image"`，只有确实需要同时读取 AX 和截图时才用 `mode:"full"`。大树不要反复 full 观察，按下文分页恢复。`app.listWindows()` 同样返回对象，用 `var { windows } = await app.listWindows();` 取窗口数组，再按观察到的窗口调用 `app.getWindowState`。
3. 从本次观察选择唯一目标执行动作。为减少往返，已确定的动作与后续观察可放在同一 cell；需要模型判断新界面时结束当前 cell，下一轮复用新观察，不重复采集。
4. 动作后重新 `app.getState` 验证任务结果。投递成功不等于生效；检查 `verified`、`effect`、`verification_required` 和实际界面，不只报告 `ok:true`。

首次调用只做发现或观察，读取返回的 API 参考后再执行动作。需要发现应用时：

```js
var { apps } = await cua.listApps({ running_only: true });
console.log(apps);
```

选定应用后，按新观察选择目标并验证动作结果：

```js
var app = cua.getApp('<从 listApps 返回的 bundle_id>');
var s = await app.getState({ mode: 'ax' });
var hits = s.find({ role: 'AXButton', name: '<本次观察到的按钮名称>' });
if (hits.length !== 1) throw new Error('目标缺失或不唯一；重新观察，不猜 index');
console.log(await app.click({ index: hits[0].index, snapshot_id: s.snapshot_id }));
s = await app.getState({ mode: 'ax' });
```

`state.find({ role?, name?, names?, contains?, limit? })` 只查询本次返回范围内的节点，不会自动重观察。旧观察是历史证据；界面变化、目标失效或分页过期后必须重新观察。

## 坐标与目标绑定

- index 动作传本次观察的 `snapshot_id`。同一个 App 句柄可补最近快照 id，但这不证明外部 UI 未变；不要猜 index。
- x/y 是所用返回图片的像素，不是屏幕坐标。坐标动作同时传该图片的 `window_id` 和 `screenshot_id`，不自行换算 Retina 或缩放比例。
- 主图身份在 `s.screenshot`，附加图在 `s.screenshotImages`；多窗口和浮层必须使用目标自己的图片和窗口身份。只需图片时用 `app.getScreenshot`，它等价于 `getState({mode:"image"})`，不要传 `mode` 或 `emit`。
- `mode:"ax"` 的 bbox 与 `rect:{x,y,width,height}` 使用窗口内点坐标，不是图片像素。局部图操作使用局部图自己的像素和身份；旧图、歧义或越界时重新观察。
- 观察文本和图片会自动展示；不要重复打印整棵树或重复显示图片。`tree_text` 为 diff 时，本地 `state.find` 仍查询本次完整节点；需要非 diff 文本用 `disable_diff:true`。
- 默认 compact 观察不保证完整树。`truncated:true` 且目标可能缺失时，用 `app.getState({mode:"ax",offset:0})` 开始完整分页，按返回的 `has_more`、`next_offset` 和 `snapshot_id` 续读；保持同一 App、窗口和 `ax_filter`，不要自行计算 offset。分页在 60 秒后或新 AX 观察后过期，过滤页为空也仍须跟随 `has_more`。
- `response_too_large` 表示结果未送达，不是目标 App 故障。下一次只读观察改用 `mode:"ax",offset:0` 分页，或缩小 `rect` / 增加 `ax_filter`；需要截图时另做 `mode:"image"`。不要用更大的 full 响应或 `disable_diff:true` 强行重试，也不要重放任何写动作。

## 输入与编辑

- 普通表单整体赋值优先 `app.setValue({ index, snapshot_id, value })`。聊天框和富文本优先 `app.typeText({ text, index, snapshot_id })`，或用已绑定图片的 x/y。
- 替换时显式 `clear:true`；保留原文用 `clear:false`，追加前确认光标位置。只需点击或放置光标时用 `app.click`；聚焦并输入可一次调用定向 `app.typeText`。
- `app.paste({ text, format? })` 向当前焦点投递一次，观察目标结果后再决定依赖该结果的动作。回执描述投递进度，不证明正文或格式；未知结果先观察，不自动重发。临时剪贴板通常恢复，用户新复制优先；未观察到完成时回执说明载荷仍保留。已有编辑操作的未决回执仍须按其原契约处理。
- 快捷键用 `app.pressKey({ keys })`，例如 `keys:"cmd+shift+g"`；它作用于当前焦点，只接受 `keys` 和 `activate`。`Return` / `space` 可能提交或触发按钮，只有任务明确需要且已确认目标时才使用。
- 选择已有文本用 `app.selectText({ index, snapshot_id, start, length })`，也可用 `text` / `prefix` / `suffix` 做唯一文本匹配。选择后核对实际选区，不假定投递已改变内容。
- 输入与发送分开判断；只有任务明确包含发送时才用 `submit` / `autosubmit` 或发送按钮。不可读控件返回 `verified:false` 时先观察，不把投递等同于失败或成功。

## 点击、滚动与拖拽

- `app.click` 支持 `hold_ms`：mouse-down 到 mouse-up 的毫秒时长，范围 0–500、默认 40。`hover_ms` 是另一段驻留，不把 renderer 的 0.8 秒准备等待写成 `hold_ms:0.8`。
- 普通点击使用本次观察的 `index + snapshot_id`，或只传 `target`：`app.click({target:{role,name}})` 会重新观察此 App 句柄最近观察的窗口（没有观察时才是主窗）并点击唯一启用目标。`role` 必填，`name` 与 `identifier` 至少提供一个非空精确匹配值；语义形式只接受 `target`、`window_id`、`when`，执行一次默认左键点击，其他鼠标参数只用于 index/坐标形式。需要绑定其他观察窗口时加 `window_id`；需要额外前置条件时再加 `when(state)`，形成守卫点击，`when` 是只读条件。歧义、条件不足或状态变化会停止，不猜目标。
- 元素已提供动作时用 `app.performSecondaryAction({ index, action, snapshot_id })`，action 必须来自观察；上下文菜单可用观察到的 `AXShowMenu`。
- 原生列表可 `app.scroll({ index, snapshot_id, page })`；页面指定位置用截图 x/y 与 `dy` / `dx`。`page` 和 `dy` 正值向上，滚动后重新定位目标。
- 单段拖拽用 `app.drag({ from_x, from_y, to_x, to_y, window_id, screenshot_id })`。批量笔画用 `app.drag({ paths })` 的参数形状，实际调用同时传窗口和图片身份：

```js
s = await app.getState({ mode: 'full' });
var shot = s.screenshot;
if (!shot) throw new Error('没有可用于拖拽的图片');
console.log(await app.drag({
  window_id: shot.window_id,
  screenshot_id: shot.screenshot_id,
  paths: [{ points: [[100, 100], [160, 140]], hold_ms: 40 }],
  abort_if_cursor_in_window: true
}));
```

批量 1–500 条路径，每条 2–1024 个点。批量不是事务；检查 `delivered` / `results`，用户干扰或失败可能只完成一部分。无法确定断点时先观察，不重放整批。

## JS 会话、输出与异常

- `mcp__kimi-cu__js` 默认 `scope:"persistent"`，顶层 App 句柄和变量可跨 cell 复用。一次性脚本用 `scope:"cell"`；局部变量不持久，但可读取已有持久句柄。
- `scope:"persistent"` 用 `console.log(value)` 或最后一个表达式输出，顶层 `return` 不可用；`scope:"cell"` 才可用 `return value`，也可用 `console.log(value)`。用 `console.log(cua.help())` 再读 API 参考。观察输出已自动返回，不要重复打印。
- 调用失败可能抛出 `cua.CuaError`；读取 `err.result` 中已有的错误和partial progress。异常会中断当前 cell，后面的观察、等待和验证语句都不会执行。失败不代表零效果，未知效果先观察，不在 catch 中整段重放。
- `mcp__kimi-cu__js_reset` 用于重建被污染的 JS 会话或按错误提示恢复。它不回滚动作、不清除服务端未决写入保护，也不恢复用户草稿。
- DSH 的多个会话共用同一条 MCP 连接及其持久 JS 状态，变量、句柄和 `mcp__kimi-cu__js_reset` 会互相影响。多个会话操作 KimiCU 时必须错开，`scope:"cell"` 也能读取已有持久变量，不能当作隔离。

## 安全与结果判断

- 默认后台输入；不使用 HID/session tap、AppleScript、cliclick 或真实光标移动绕过限制。一切前台切换都按同一标准：`activate:true` 和 `app.activateWindow` 只在任务不激活就无法完成且用户已授权前台操作时使用，尽可能不用；不用于观察、聚焦或作为未知效果的自动重试。
- 发送、提交、删除、付款等不可逆操作必须先向用户复述目标和范围并获得确认。输入测试不得发送消息。
- `foreground_changed:false` 不单独证明窗口层叠未变。发现抬窗、焦点或输入法干扰时停止相关重试并如实说明。
- 截图出现密码、银行等敏感内容时，只处理用户明确要求的目标，不读取或复述无关信息。
- **真实指针和键盘输入只做兜底。** 优先使用后台输入、控件动作等不移动真实指针的方法；确认这些方法无法完成任务后，才使用真实指针或键盘输入作为最后手段。使用前先向用户说明原因、目标和操作范围并取得同意；操作结束后恢复指针、窗口和侧栏状态。不把真实指针用于日常观察、聚焦或未知效果的自动重试。

## CodeAct 入口迁移与排障

当前连接没有 `mcp__kimi-cu__js` / `mcp__kimi-cu__js_reset` 时，按旧 App、旧插件、旧 MCP 入口或旧会话处理。先调用 `kimi_cu_status({refresh:true})` 重新检测并尝试补连：缺装时把返回的安装步骤转告用户，由用户完成首次安装和系统授权，再重新检测；已安装时按本机检查和连接状态定位故障，不要只笼统建议重连。

`kimi_cu_status` 会报告 App 版本、最低要求和安装步骤。能看到本 Skill 只说明插件已更新，不代表 App 已满足版本要求；必须核对实际 App 版本。

1. **先更新 App。** App 不支持 CodeAct 或缺少运行时时，只更新 skill 不会增加 CodeAct 能力。App 实际版本和安装步骤以 `kimi_cu_status` 的返回为准；需要手动安装、升级或完整重装时使用官方流程：

   ```bash
   curl -fsSL https://cdn.kimi.com/kimi-computer-use/latest/setup_macos.sh | bash
   ```

2. **重连后再 reset。** 在 DSH 中重连或新建 MCP 会话，然后调用 `mcp__kimi-cu__js_reset`。仅 reset 不会替换旧 MCP host；重连后重新观察，不沿用旧 index、snapshot、截图或 App 句柄。曾经加载旧插件时还要新建对话：已经注入当前对话的旧 `sessionStart` 说明不会随 MCP 重连或 reset 撤回。
3. **只读验证。** 先运行 `console.log(cua.help())` 和 `console.log(await cua.listApps({ running_only:true }))`，确认新入口和运行时，再执行实际操作。

## 服务和权限

KimiCU 权限由 launchd 服务持有。日常观察和操作只走 CodeAct；CLI 仅用于安装与排障，不用 CLI 截图或树输出生成 CodeAct 坐标/index。

```bash
ls /Applications/KimiCU.app/Contents/MacOS/kimi-cu
/Applications/KimiCU.app/Contents/MacOS/kimi-cu service-status
/Applications/KimiCU.app/Contents/MacOS/kimi-cu xpc-ping
```

`xpc-ping` 应报告 `accessibility=true`、`screenRecording=true`，运行时连接还可检查 `runtimeSocket` 是否 listening。`kimi-cu doctor` 现在也会先询问服务，并把**服务侧**权限与「本终端进程」的权限分开列出（终端自身的 ❌ 与服务的授权无关）；但服务不可达时 doctor 只能报「未知」并以非零退出，最小判断仍以 `xpc-ping` 为准。

- 服务未注册时用 `/Applications/KimiCU.app/Contents/MacOS/kimi-cu install`；已经注册但仍不通时保留错误继续定位，不反复安装。
- `permission_required` 会立即返回；按 `error.result.recovery` 指定的入口和权限引导用户授权，授权后再试。仅需文字时可显式用 `mode:"ax"`；这不会生成新截图。需要等待用户授权时使用 `kimi-cu request-permissions --ax` 或 `--screen`。
- `stale_window` 先重新列举目标；`feature_disabled` 需要启用相应功能。排查 `deadline_exceeded` 可查看 `stage`、`queue_ms`、`capture_ms`。超时不表示之前的输入没发生，先观察目标，不要自动重发。
- 收到新版本提示时转告用户。升级 App 或插件后仍需重连 MCP 并 `mcp__kimi-cu__js_reset`，当前会话不会热更新。

### 一键恢复 `fix`

用户要求“修复 CU／恢复初始可用状态”时，在 **CU JS 之外的终端**执行：

```bash
/Applications/KimiCU.app/Contents/MacOS/kimi-cu fix --json
```

执行前说明它会重建 KimiCU 服务、结束旧 CodeAct 会话，之后需要重连 MCP。用户已明确要求这项恢复时直接执行，不反复确认。仅检查、不清理现有会话时用 `fix --check --json`。

`ok:true` 且退出码为 0 才表示本次检查通过：服务权限、运行时、活服务二进制身份，以及新 CodeAct 会话的只读调用全部成功。恢复后重连 MCP、调用 `mcp__kimi-cu__js_reset`，重新发现并观察目标；旧 App 句柄、index、snapshot 和图片身份不再使用。`fix` 不回滚已发生的输入，也不代表未知输入未执行。

按结构化结果处理失败，不循环 reset／fix：`busy` 表示录制、输入或旧经典 MCP 会话仍需结束；`permission_required` 引导用户授权；`feature_disabled` 由用户启用 CU；`reinstall_required` 使用上文官方安装器恢复完整签名包；`update_pending` 先完成已有安装／回滚。`fix` 保留权限、功能开关、用户文件和应用内容。它验证桌面 CU；供应商容量及审批状态仍按各自错误处理。旧 App 返回 `unknown command: fix` 时先完整更新 App，更新 skill 本身不会增加该命令。
