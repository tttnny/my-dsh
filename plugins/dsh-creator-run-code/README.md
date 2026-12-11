# @lynn123411/dsh-creator-run-code

## 概述

让内置创造模式使用 DSH 的 `run_code`。模型可以在一次 TypeScript 调用里组合多个工具，只把所需结果写入上下文。插件管理、提问和计划审阅沿用 DSH 的直接调用入口。

## 安装与开关

在 Web 的「插件」页，通过「添加插件」选择本目录的绝对路径。启用后，从原来的创造模式入口新建会话。关闭 bundle 后，新建创造模式会话即可恢复原来的直接调用方式。

发布后可用 `dsh plugin --profile web add @lynn123411/dsh-creator-run-code` 安装。

## 配置

本地 bundle 以 DSH `0.3.0-alpha.1` 为基线。它使用内置的 Node PTC 运行时和权限配置，并读取创造模式实际启用的工具和技能，包括在 Web 中保存的预设编辑。

## 实现

第一次运行时，bundle 根据会话选定的预设接入程序化调用。前台和后台工作流都在工具派发内同步发布启动事件，适配层在这里关联当前会话，再把运行与子代理事件写入该会话。DSH 原有的工作流卡片展示进度和状态。返回值仍由前台工具结果或后台任务通知提供。

## 模型体验

通过 `tools.cordis_inspect(...)` 检查 DSH API，直接调用 `plugin_manager` 管理当前 profile 插件。提问和计划审阅也直接调用，各自按宿主的交互流程等待。前台工作流受 `run_code` 的超时约束，长工作流可用 `tools.workflow` 的 `run_in_background: true` 取得 job ID。

## 限制

已经开始运行的会话继续使用该会话的工具注册表。升级 DSH 时需要重新验证工具路由和工作流记录。

## 验证

运行 `pnpm check` 验证工具路由、CUA 说明和工作流记录。在独立 Web profile 中验证创造模式的 `run_code`、直接调用、前后台工作流和预设编辑。
