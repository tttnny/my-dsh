# 用一条根层 Loader 行装载插件的宿主和浏览器半边

有浏览器半边的自有插件用 bundle patch 插入一条根层 Loader 行，同时在该行装载宿主模块。浏览器的 `dsh-client-modules` 遍历根 Loader 树，preset 的独立树不会进入这次遍历。把两个半边放在同一条行上，可以用一次 bundle 安装启用它们，也避免注册两次宿主模块。

拷问表单沿用原来手写工具行的 id。Loader 按 id 合并条目，用户升级后即使还留着旧装配，也只会注册一次表单。

[客户端装配约定](../rules/client-wiring.md#工具行没落成-root-entry)
