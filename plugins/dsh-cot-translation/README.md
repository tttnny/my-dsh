# @lynn123411/dsh-cot-translation

思考过程翻译增强：在官方「思考过程机器翻译」设置页接入第三方 OpenAI Chat 兼容接口，并扩展翻译服务提供 `openai-chat` 提供方。

## 概述

- **第三方 API 翻译**：在「思考过程机器翻译」中选择 OpenAI Chat 后，展开的思考内容会发送至配置的 OpenAI Chat 兼容服务。支持 API 基础地址、模型 ID、API 密钥（存于宿主凭据存储）与连通性测试。
- **翻译服务增强**：内建 `native-plus-translator` 与 `native-plus-cot-translation` 两个宿主子组件，向官方翻译服务注册 `openai-chat` 提供方并接管其翻译请求。
- **独立配置页**：插件详情页提供「思考过程翻译」开关、状态与前往「思考过程机器翻译」设置的入口。

## 安装与开关

```sh
dsh plugin --profile web add @lynn123411/dsh-cot-translation
```

在「插件 → 已安装 → 思考过程翻译」打开详情页，用「使用第三方 API 翻译思考过程」开关即时启用或停用。停用后宿主子组件随之卸载，官方翻译服务回到原本的提供方列表。

## 配置

所有配置归属 `dsh-cot-translation` 命名空间（均为 `volatile`）：

- `thirdPartyTranslation`（默认开）：是否启用第三方 OpenAI Chat 兼容接口的思考过程翻译。

## 实现

- **宿主半边**：`src/index.ts` 按 `thirdPartyTranslation` 的开关提供 `nativePlusTranslation` 门控服务；`cordis.patch.yml` 装配主入口、`./translator` 与 `./cot-translation` 三个宿主入口，`package.json` 导出 `./typert`。`scripts/build-translation.mjs` 从上游翻译源码构建兼容子入口并锁定其 SHA-256。
- **浏览器半边**：`src/client/index.ts` 注册 `plugins.bundle.config` 配置卡；`src/client/conversation/translation-extension.ts` 在官方「思考过程机器翻译」设置页注入第三方 API 配置区与翻译面板。

## 模型体验

无（不改动模型提示词、工具列表或对话请求载荷）。

## 限制

- 上游翻译源码锁定在 `0.3.0-rc.4`，其源码 SHA-256 由 `scripts/test-upstream-pin.mjs` 校验；上游变更后需复核兼容补丁。
- 首次启用时需重启 DSH Host 让 `typert-loader` 加载新的协议清单。

## 验证

```sh
cd plugins/dsh-cot-translation && pnpm check
```

覆盖 TypeScript 类型检查、构建、宿主烟测、上游翻译源码 SHA-256 锁定校验、第三方翻译全链路测试、客户端烟测、宿主子入口清单检查与 `lib/` 未跟踪检查。
