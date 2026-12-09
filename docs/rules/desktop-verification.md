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

## 未发布构建装到桌面 profile

只在用户报告桌面缺陷、任务要求实测修复时使用。

这是临时验证副本，不是开发副本；不经过 `dev-link`，也不改 profile 清单，验证后恢复或记录。

1. 征得用户同意，退出桌面 App。
2. 备份 `~/.dsh/profiles/desktop/package.json` 和 `~/.dsh/profiles/desktop/node_modules/@lynn123411/<插件>`。
3. 在插件目录构建并跑包级检查；用 `pnpm pack` 生成发布包（含 `package.json` 与 `files` 列出的产物）。
4. 先删 profile 里旧的 `node_modules/@lynn123411/<插件>`，再把打包产物解压到该目录；不要复制 `node_modules`、`build.mjs`、`pnpm-lock.yaml`。`package.json` 里的发布版本不改。
5. 重启 App 实测；完成后恢复备份，或在交付说明里记录手工覆盖、备份位置和恢复方法。
6. `package.json` 仍指向发布版；下次安装或更新会覆盖手工副本。修复要随发布版才能持久，见[发版与退役](./release.md)。
