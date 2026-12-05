# 插件从页面消失、宿主日志无异常

## 先看浏览器同步诊断

先查插件页的同步提示。改动产物后按[开发副本](./dev-copy.md#生效时机)核对实际加载的构建。

## 客户端半边读了未声明的服务

Client 接线测试用会拒绝未声明服务读取的替身，保留一条反例验证替身会抛错。把测试纳入包的 `check`，参考[翻译接线测试](../../plugins/dsh-chat-translate/scripts/test-client-wiring.mjs)。

## 工具行没落成 root entry

带 Client 的包直接登记到 profile 的 bundle 清单。包内用一条裸包名的根层 Loader insert 行同时承载 Host 与 Client。见[装配决策](../adr/0001-load-plugin-halves-from-one-root-entry.md)。

遇到 `multiple active Loader sources` 时，优先检查开发 `link:` 与已安装副本是否同时参与组合。用[开发软链检查](./dev-copy.md#建立与校验)核对本地指向。

## 浏览器半边能 require 什么

宿主共享实例和纯工具库的内联边界按[模块装配决策](../adr/0011-share-host-modules-and-inline-browser-resources.md)处理。可按包名显式内联纯工具库，例如 `@deepseek-ai/dsh-util-text-search`。

## 客户端同步配置

改动同步配置时，验证值更新后同一组件收到新值且无需重挂载。

## 接管座位与子座位

接管型 slot 涉及子座位时，用真 `SlotCore` 验证第三方注册、重复声明与卸载后的归属。

## 接管型 slot 验收

升版后在[已连接页面](./plugin-ui.md#看一眼界面)打开含目标 key 的真实会话，核对插件根标记（如 `dsh-ct-root`）和样式。实装渲染回退可能被 jsdom 替身掩盖，根标记消失时查浏览器错误。
