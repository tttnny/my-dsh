# my-dsh 工作约定

Node 24 + pnpm 的 DSH 插件仓库。包内改完跑 `corepack pnpm check`；跨包或基础设施改动跑 `npm run check`。改行为前先让旧行为或反例失败。

## 运行与发布

- 查运行版用 `Runtime.getVersion`；源码/升级先跑 `node tools/dsh-env.mjs`，基线用 `node tools/dsh-baseline.mjs --check`。
- 开发副本只以 `link:` 接入 `web`；其他 profile 用发布版。新插件 `node tools/new-plugin.mjs`；工作树缺依赖 `node tools/worktree-links.mjs`。
- `git push`、`npm publish`、`npm deprecate` 需用户明确授权；正式发布以 CI 成功为结束，不轮询 npm 或市场。

## 配置页

- 用 `tools/ui/config-page.tsx` 的 `ConfigPage/ConfigGroup/ConfigRow/ConfigSwitch/ConfigError` 和宿主控件；不要自绘按钮、开关或菜单。保存失败在对应卡片内给可重试错误；中英文案同键。窄屏和深浅主题下检查长标签、保存状态和出错字段。
- 内置 item 的快捷控件用 keyed slot `plugins.item.control`（key 是注册 id）；设置页用可选 `pluginNavigation.openItem(id)`，不要把 `pluginNavigation` 写进顶层 `inject`。

## 取证

- 缓存命中率 = 缓存读 /（未缓存输入 + 缓存读 + 缓存写）；目标值不是预测值。实测、因果、推算、长期预测分开写，标样本、版本、时间窗和未验证层次。
- `cache-evidence` 的字段、输出与校验看 `node tools/cache-evidence.mjs --help` 和 `scripts/check/test-agent-tools.mjs`；长输出放根 `tmp/`。

## 验证 Web

需要浏览器时用 ego-browser；页面操作返回 Not allowed 时先 `await task.newPage()` 再导航，仍失败就停下说明，不直连 CDP。需要用户刷新桌面窗口时先问。
