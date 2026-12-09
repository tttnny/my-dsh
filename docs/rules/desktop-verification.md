# 桌面端验收（用户报告缺陷时）

本仓的插件开发和更新不检查桌面端是否正常。只有用户自己发现桌面端不正常、让 agent 来修时，才按本文验收。

## 边界

- **分清合成与真实指针。** 合成点击不能证明原生命中测试。
- **真实指针路径。** macOS 上的桌面悬停与窗口拖动区命中用系统级输入走完整路径；本仓不封装系统级指针工具，需要时由用户手动操作，或经用户同意临时使用系统输入。结束后恢复指针与窗口状态。
- **结果以回读为准。** `ok` 只代表投递；`user_intervened:true` 不能当验证成功。
- 平台细节见 [KimiCU 插件限制](../../plugins/dsh-kimi-cu/README.md#限制)。

## 工具

- 看 macOS 桌面壳的 DOM 状态、执行表达式、截图：[dsh-desktop](../../tools/dsh-desktop.mjs) 的 `state`、`eval`、`screenshot`。`state` 和 `screenshot` 只读页面状态；`eval` 执行任意表达式，可能改变页面。参数见 `node tools/dsh-desktop.mjs --help`。
- `launch` 只启动；`restart` 会结束并重启。两者都先取得用户同意。

## 待测插件链接到桌面 profile

只在用户报告桌面缺陷、需要实测未发布改动时使用。`dev-link` 仍只管理 `web` 开发副本，不修改其他 profile。

1. 在插件目录完成构建并跑通包级 `pnpm check`。
2. 记录或备份 `~/.dsh/profiles/desktop/package.json` 中的原依赖声明，以便验证后恢复。
3. 若 `desktop` profile 原先已安装该插件（含已发布版本或旧副本），先移除它；再以 `link:` 链接本仓插件目录，并确认该包名仍在 `~/.dsh/profiles/desktop/package.json` 的 `dsh.profile.bundles` 中。
   - **入口注意**：直接运行 `dsh plugin --profile desktop` 会被 CLI 拒绝（`profile "desktop" is managed exclusively by the Electron application`）。当前 `dsh-desktop-host` 未挂载 HMR，因此**必须先征得用户同意退出桌面 App**，再用桌面内置 CLI 入口执行：
     `ELECTRON_RUN_AS_NODE=1 "/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness" --expose-internals "/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js" plugin --profile desktop remove <包名>`
     和 `... add link:<插件绝对路径> --offline`。
   - 若未来桌面宿主持有 HMR 且通过桌面内置 `plugin_manager` 安装/卸载能热生效，可在确认未返回 `restart-required` / `stop-profile` 时不退出、不重启。
4. **按需重启**：只在需要重启桌面端插件才生效时（如 `desktop` 未启用 HMR、改动涉及 Host/不可热重载模块，或 `plugin_manager` 返回 `restart-required`；以及需要新拉起 9223 调试端口做 DOM/截图验收时），先征得用户同意再启动或重启桌面 App。若改动已直接生效，不重启桌面端。
5. 实测完成后，按用户意愿决定保留该 `link:` 或移除它并装回原版本（原版本声明参考第 2 步备份；持久修复仍以[发版与退役](./release.md)为准）。
