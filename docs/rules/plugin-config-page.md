# 插件配置页（`plugins.bundle.config`）

本仓自有插件的配置卡统一放在 bundle 详情页。接线保留在各包内，参考[翻译配置接线](../../plugins/dsh-chat-translate/src/client/settings/plugin-page.ts)和[子代理试判配置接线](../../plugins/dsh-subagent-judge-dispatch/src/client/settings/plugin-page.ts)。

新表单沿用宿主插件页的保存规范。维护现役自动保存界面时，按包内实现与测试核对现有写入行为。

## 静默失败

本仓卡片使用本包 patch 里的行 `id` 作为 Host 设置命名空间。卡片缺失时核对该命名空间是否已提供。接线测试断言预期的 slot 和 key，并在已连接页面核对配置卡读写与中英文元数据。
