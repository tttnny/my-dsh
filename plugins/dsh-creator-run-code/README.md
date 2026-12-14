# @lynn123411/dsh-creator-run-code

## 概述

创造模式使用 DSH 原生 `run_code`：一次 TypeScript 调用可组合工具，用 `inspect` 选取需要的结果。插件保留原生 PTC 预设，记录创造模式中的嵌套工作流运行卡片；不增加独立配置或引导卡。

## 安装与开关

在 Web 的「插件」页添加本地插件目录，按 DSH 提示完成加载后新建创造模式会话。发布后还可以运行 `dsh plugin --profile web add @lynn123411/dsh-creator-run-code` 安装。关闭整个 bundle 并重新加载配置后，新会话恢复官方创造模式；已启动的会话保留原有预设版本。

电脑操作由 DSH 内置设置控制：开启「自动电脑操作」后，CUA provider 会自动给创造模式会话注册 `cua_run_code` 和它的操作指引，与 PTC 拿到电脑操作工具的方式相同；未开启时不注册。创造模式不是 `ptc` preset，因此走 provider 的非 PTC 路径。插件本身不增加额外开关、提示或入口。

## 配置

插件没有独立配置项。创造模式补丁来自构建时使用的 DSH 内核；Web 编辑器保存的预设覆盖优先级更高。如果创造模式没有 `run_code`，先检查 profile 中是否已有 `preset-cordis` 覆盖，保留自定义内容后再合并。

## 实现

构建从同版 `@deepseek-ai/dsh-web-app` 的 `ptc` 与 `cordis` 预设生成 `preset-cordis` 替换，保留创造模式的身份、工具与工作流配置；补丁头记录生成所用的 DSH 基线。另有一条根层装配行用于 bundle 清单发现，宿主行为仍随 `preset-cordis` 装载。宿主只监听工作流事件补充嵌套卡片记录，不改写系统提示，也不提供客户端界面。

## 模型体验

- 在 `run_code` 内调用 `tools.cordis_inspect`、`tools.plugin_manager`、`tools.ask_user_question` 等工具；计划审阅按当前步骤的 SDK 调用。
- 电脑操作工具及其说明完全由 CUA provider 管理；开启 `ui-cua` 时为创造模式注册 `cua_run_code`，关闭时不加载，与 PTC 一致。

## 限制

交互等待和前台工作流受原生 `run_code` 超时限制。长工作流可设置 `run_in_background: true`，随后按任务 ID 获取结果。

## 验证

当前基线为 DSH `0.3.0-rc.2`。在插件目录运行：

```sh
pnpm build
pnpm check
```

`pnpm check` 运行离线单测；检测到已安装的 DSH 内核时，再校验生成的预设补丁并运行真实 Cordis 运行时验证，没有内核时这两项会打印明确的 skip。`pnpm build` 优先使用 `DSH_INSTALL_DIR`，未指定时使用仓库工具定位的内核；升级 DSH 后重新构建并审查生成差异。发布包携带生成的补丁，安装时无需运行构建脚本。
