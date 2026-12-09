# 桌面端验收（用户报告缺陷时）

本仓的插件开发和更新不检查桌面端是否正常。只有用户自己发现桌面端不正常、让 agent 来修时，才按本文验收。

## 边界

- **分清合成与真实指针。** 合成点击不能证明原生命中测试。
- **真实指针路径。** macOS 上的桌面悬停与窗口拖动区命中用系统级输入走完整路径；先取得用户同意，结束后恢复指针与窗口状态。
- **结果以回读为准。** `ok` 只代表投递；`user_intervened:true` 不能当验证成功。窗口级快捷键需要 key window；浏览器控制依赖 Kimi browser extension；CodeAct 的 JS 内核受 TCC 限制。
- 平台细节见 [KimiCU 插件限制](../../plugins/dsh-kimi-cu/README.md#限制)。

## 工具

- 看 macOS 桌面壳的 DOM 状态、执行表达式、截图：[dsh-desktop](../../tools/dsh-desktop.mjs) 的 `state`、`eval`、`screenshot`。它只读页面状态，不替代真实指针验收。
- `launch` 只启动；`restart` 会结束并重启。两者都先取得用户同意。

## 未发布构建装到桌面 profile

只在用户报告桌面缺陷、任务要求实测修复时使用。

1. 征得用户同意，退出桌面 App。
2. 备份 `~/.dsh/profiles/desktop/package.json` 和 `~/.dsh/profiles/desktop/node_modules/@lynn123411/<插件>`。
3. 在插件目录构建并跑包级检查；`lib/` 是桌面加载的产物。
4. 把构建好的包目录复制到 profile 的 `node_modules/@lynn123411/<插件>`；`package.json` 里的发布版本不改。
5. 重启 App 实测；完成后恢复备份，或在交付说明里记录手工覆盖、备份位置和恢复方法。
6. `package.json` 仍指向发布版；下次安装或更新会覆盖手工副本。修复要随发布版才能持久，见[发版与退役](./release.md)。
