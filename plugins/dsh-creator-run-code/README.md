# @lynn123411/dsh-creator-run-code

## 概述

让内置创造模式使用 DSH 的 `run_code`。模型可以在一次 TypeScript 调用里组合多个工具，只把所需结果写入上下文。

## 安装与开关

在 Web 的「插件」页，通过「添加插件」选择本目录的绝对路径。启用后，从原来的创造模式入口新建会话。关闭 bundle 后，新建创造模式会话即可恢复原来的直接调用方式。

发布后可用 `dsh plugin --profile web add @lynn123411/dsh-creator-run-code` 安装。

## 配置

本地 bundle 以 DSH `0.3.0-alpha.1` 为基线。它覆盖 Web 的 `preset-cordis`，继续使用内置的 Node PTC 运行时与权限配置。

## 实现

创造模式挂载内置 `tool-registry-ptc`，现有工具经生成的 SDK 调用。前台和后台工作流都在工具派发内同步发布启动事件，适配层在这里关联当前会话，再把运行与子代理事件写入该会话。DSH 原有的工作流卡片展示进度和状态。返回值仍由前台工具结果或后台任务通知提供。

## 模型体验

通过 `tools.cordis_inspect(...)` 检查 DSH API，使用 `tools.plugin_manager(...)` 管理当前 profile 插件。插件管理沿用 DSH 的权限检查和安装结果。前台工作流受 `run_code` 的超时约束，长任务可通过 `tools.workflow({ ..., run_in_background: true })` 取得 job ID。

## 限制

预设补丁替换该版本的完整创造模式配置。升级 DSH 时需要对照新版本的内置声明，并重新验证工作流记录及插件管理。已打开的会话使用创建时的预设版本。

## 验证

运行 `pnpm check` 验证工作流记录适配。安装测试使用独立 Web profile，检查创造模式的 `run_code`、前后台工作流和插件管理。
