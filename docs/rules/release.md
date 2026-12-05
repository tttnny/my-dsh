# 发版与退役

## 发完即止

按[发布授权](../../AGENTS.md#硬约束)执行。确认 GitHub Actions 上传成功、插件索引已部署后报告版本并结束。若索引失败，报告实际状态。安装、解包与启动验收放在发布前。

## 在 GitHub Actions 里发

正式发布从 `main` 手动触发 [publish 工作流](../../.github/workflows/publish.yml)。触发前提交各包的 `package.json` 版本，用 `publish-plan` 核对预期包和版本均可发布。整仓升版先通过[内核基线检查](./kernel-upgrade.md)，再按已核对的包名单触发。发布门禁由工作流执行，本机复跑按[仓库级 check 与 CI](./plugins.md#仓库级-check-与-ci)判断。

批量上传中途失败时，先从发布步骤和任务摘要确认已上传的包，再只对剩余包重跑。registry 传播延迟期间以发布结果核对上传状态。

## 发布后索引重建

索引由 [market 工作流](../../.github/workflows/market.yml)生成和部署。发布时索引任务会等待 registry 的完整元数据出现目标版本和标签。若包已上传、索引等传播超时，待元数据可读后重跑失败的索引任务，或用同一批 `expected` 手动触发 `market`。

## 发布不回装

发布前用 `web` 开发副本验收，发布后按[开发副本规则](./dev-copy.md#保持软链)保持 `link:`。

## 产物与清单

- 自有 scoped 包声明 `publishConfig.access: "public"`。生成的运行产物忽略入库、纳入 `files`，手写源码照常跟踪。删文件时同步 `files`、`scripts` 与相关检查。
- 发布声明文件的包先清空再重建声明目录，生成失败须令构建失败。见 [ADR 0005](../adr/0005-rebuild-translation-type-declarations.md)。
- 发布时核对已声明的详情资源进入归档。

## 查已发布版本

发布资格以 `publish-plan` 核对的 registry 完整版本表为准。

## 用户反馈『刚发的包装不上』

索引可用后，安装工具用的缩写元数据仍可能暂时返回 404。排查时以 `Accept: application/vnd.npm.install-v1+json` 单独请求 registry，同步核对安装缓存。

## 退役（归档）

1. 原目录移到 `archive/plugins/<目录>` 或 `archive/presets/<id>`，保留包名和包内 README。归档包退出后续发版与内核适配。
2. 清理根 README 对应行、现役引用和专用检查。preset 同时更新 [order 台账](./presets.md#order-台账)、[抄本登记](../../tools/lib/preset-copies.json)和专用探针。
3. 用各 profile 的插件管理器卸载归档包，核对依赖和 bundle 登记已移除，避免下次同步装回。再核对孤儿链接，由 `dev-link` 清理 `web` 中的残留。
4. 运行 `npm run check`，确认现役目录无归档包的引用。

若用户下令弃用已发布包，把全部版本标为弃用，消息指向归档路径并说明最后可用版本。
