# 插件配置页与详情图

## 共用配置页

新建带配置页的插件时，运行 `node tools/new-plugin.mjs dsh-<name> --config-ui`。脚手架会声明宿主控件依赖、配置类型解析，并生成 `src/client/config-ui.ts` 作为[共享组件](../../tools/ui/config-page.tsx)的入口。配置页随插件构建，用户可以单独安装。

```tsx
import { ConfigPage, ConfigGroup, ConfigSwitch } from './config-ui.js';

return (
  <ConfigPage>
    <ConfigGroup title={t('appearance')}>
      <ConfigSwitch
        field="warm"
        label={t('warm.label')}
        hint={t('warm.hint')}
        checked={warm}
        disabled={saving}
        onChange={setWarm}
      />
    </ConfigGroup>
  </ConfigPage>
);
```

- `ConfigPage` 统一内容宽度和组间距。每个 `ConfigGroup` 自带标题、可选说明和圆角卡片，直接放入多行就有分隔线。
- 布尔项用 `ConfigSwitch`。其他控件用 `ConfigRow`，通过子函数接收 `label` 和 `describedBy`，将它们传给控件的无障碍属性。菜单和折叠项继续用 [config-controls.css](../../tools/ui/config-controls.css)。
- 保存状态由插件维护。失败时将 `ConfigError` 放在对应卡片末尾，传入 `message`、`retryLabel` 和 `onRetry`。
- 已有插件可参考[主题与字体](../../plugins/dsh-theme/src/client/card.tsx)及其 [TypeScript 配置](../../plugins/dsh-theme/tsconfig.json)。圆角、卡片底色和分隔线跟随宿主主题。修改通用布局时统一改共享组件，并重新构建使用它的插件。

## 交互与取材

- **配置页**　先看当前版本功能相近的官方插件，slot 契约以 `@deepseek-ai/dsh-client-ui-plugin-manager` 的 `slot-contract.ts` 为准。沿用宿主控件和主题，单项直接成行，多项按用户要做的事分组。只解释影响选择的差异和风险。需要给内置 item 的卡片和详情页头加同一个快捷控件时，用 0.3.0-rc.3 的 keyed slot `plugins.item.control`（key 是该 item 的注册 id），不要往 `plugins.item` 的 summary 里塞按钮；跳内置设置页用可选的 `pluginNavigation.openItem(id)`，无 `pluginManager` 权限时不要把它写进顶层 `inject`。
- **交互**　在窄屏和深浅主题下确认长标签、保存状态与出错字段都能看清。折叠项出错时，直接带用户到出错处。新用 `plugins.item.control`、`pluginNavigation.openItem` 时，把 slot 名、key 和 `ctx.get('pluginNavigation')` 的读取写进该包 `smoke-client` 的 inject 断言，并在目标 Web 实例验证。`HoverCard` 自 DSH 0.3.0-rc.3 起在 `disabled` 由真转假且指针仍在 anchor 内时会重新等 dwell 后打开，这是预期行为。

## 详情图

动笔前对照实际界面和下方配置区，只画配置区没有展示的使用效果。没有新增信息就留空。

`python3 -B tools/preview-svg/gen.py --only <插件目录名>`
