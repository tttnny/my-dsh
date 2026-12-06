# 开发副本（`link:` 软链接）

本仓只在 `web` 开发 profile 把自有包 `link:` 到仓库目录。`DEV_PROFILE` 定义在 [tools/lib/repo.mjs](../../tools/lib/repo.mjs)。其他 profile 按发布版管理。

## 建立与校验

在 `web` 创造模式用官方插件管理器安装本仓包目录。`dev-link` 只写 `web`，可只读检查其他 profile。bundle 登记由插件管理器处理。仓库工具见[工具索引](../../tools/README.md)，清理归档包见[退役归档](./release.md#退役归档)。

## 保持软链

更新后用 `dev-link` 核对开发副本。需要固定到发布版时显式指定版本。依赖目录和 worktree 的依赖软链接按 [ADR 0003](../adr/0003-ignore-dependency-symlinks.md) 忽略。

## 生效时机

在改动包的目录构建。涉及多个输出文件时，先写依赖文件，最后更新客户端入口。构建后用插件管理器重组 Web profile，并按[客户端接线](./client-wiring.md)核对浏览器实载产物。调试宿主 checkout 本身时，先确认同一 checkout 的 `pnpm run dev:web` 正在运行，再依赖客户端热更新。Web shell 和普通包改动须重建对应产物并刷新既有实例。查宿主日志用 `dsh-env`，隔离冒烟和下载验证见[验证 Web 实例](../../tools/README.md#验证-web-实例)。
