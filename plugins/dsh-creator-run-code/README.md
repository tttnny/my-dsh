# @lynn123411/dsh-creator-run-code

## 概述

创造模式使用 DSH 原生 `run_code`。在一次 TypeScript 调用中组合工具，通过 `inspect` 选取需要的结果。原生 PTC 预设保持不变。

## 安装与开关

在 Web 的「插件」页添加本地插件目录。按 DSH 提示完成加载后，新建创造模式会话。关闭整个 bundle 并重新加载配置后，新会话恢复官方创造模式。已启动的会话保留原有预设版本。

发布后也可运行 `dsh plugin --profile web add @lynn123411/dsh-creator-run-code` 安装。

## 配置

Web 编辑器保存的预设覆盖优先级更高。如果创造模式没有 `run_code`，先检查 profile 中是否已有 `preset-cordis` 覆盖。保留自定义内容，再决定怎样合并。

## 实现

构建时从同一版 `@deepseek-ai/dsh-web-app` 读取 `ptc` 和 `cordis`。生成的补丁只替换 `preset-cordis`，保留创造模式的 ID、顺序、身份说明、技能过滤、Cordis 工具、插件市场和工作流。其余配置来自 PTC，包括文档工具、工具注册表和插件管理。

原生 PTC 负责 SDK、权限与执行。插件补充电脑操作的调用说明，并为嵌套的前后台工作流记录进度事件。SDK 使用官方完整类型声明。

## 模型体验

- 在 `run_code` 内调用 `tools.cordis_inspect`、`tools.plugin_manager` 和 `tools.ask_user_question`。计划审阅按当前步骤的 SDK 调用。
- 若有 `tools.cua_run_code`，在内层程序使用全局 `cua`。其他工具在外层调用。

## 限制

交互等待和前台工作流受原生 `run_code` 超时限制。长工作流可设置 `run_in_background: true`，随后按任务 ID 获取结果。

## 验证

当前基线为 DSH `0.3.0-alpha.1`。在插件目录运行以下命令。

```sh
pnpm build
pnpm check
pnpm run check:upstream
pnpm run check:runtime
```

`build` 优先使用 `DSH_INSTALL_DIR`，未指定时使用仓库工具定位的内核。升级 DSH 后重新构建并审查生成差异。发布包携带生成的补丁，安装时无需运行构建脚本。

`check` 运行独立单测。`check:upstream` 用内核的 Cordis 解析器组合补丁，检查生成结果和官方 PTC 配置。`check:runtime` 在独立 Cordis 上下文执行 Node PTC，使用宿主服务替身，验证单一 SDK、提问、插件列表、图片回传和工作流进度。
