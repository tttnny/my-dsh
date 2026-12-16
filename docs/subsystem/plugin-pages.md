# 插件配置页与详情图

- **配置页**　先看当前版本功能相近的官方插件，slot 契约以 `@deepseek-ai/dsh-client-ui-plugin-manager` 的 `slot-contract.ts` 为准。沿用宿主控件和主题，单项直接成行，多项按用户要做的事分组。只解释影响选择的差异和风险。需要给内置 item 的卡片和详情页头加同一个快捷控件时，用 0.3.0-rc.3 的 keyed slot `plugins.item.control`（key 是该 item 的注册 id），不要往 `plugins.item` 的 summary 里塞按钮；跳内置设置页用可选的 `pluginNavigation.openItem(id)`，无 `pluginManager` 权限时不要把它写进顶层 `inject`。
- **交互**　在窄屏和深浅主题下确认长标签、保存状态与出错字段都能看清。折叠项出错时，直接带用户到出错处。新用 `plugins.item.control`、`pluginNavigation.openItem` 时，把 slot 名、key 和 `ctx.get('pluginNavigation')` 的读取写进该包 `smoke-client` 的 inject 断言，并在目标 Web 实例验证。`HoverCard` 自 DSH 0.3.0-rc.3 起在 `disabled` 由真转假且指针仍在 anchor 内时会重新等 dwell 后打开，这是预期行为。
- **详情图**　动笔前先读所画区域的实现或查看真实截图。按宿主的布局、文案和状态画一个真实结果，可删减无关细节，不凭想象添加控件。没有值得展示的内容就留空。
