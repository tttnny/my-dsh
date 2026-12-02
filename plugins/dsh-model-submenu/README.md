# @lynn123411/dsh-model-submenu

点击输入框的模型行可从当前模型和收藏中快速选择，点击右侧箭头可搜索和收藏各供应商的模型。推理等级在 DSH 的原生菜单里选择，插件在切换模型时恢复各模型上次使用的档位。

## 概述

- **快捷选择和完整目录**：点击「模型」或当前模型名称，打开只列出当前模型与收藏的快捷选择器。点击快捷选择器底部的「浏览全部模型」，或点击模型行右侧的箭头，即可打开包含搜索和供应商标签页的完整弹窗。把鼠标悬停在箭头上，或用键盘聚焦箭头，会出现「浏览全部模型」提示。当前模型还未选定或已不在目录中时，输入框工具栏的「浏览模型」也能打开完整弹窗。
- **收藏靠前**：每行右侧的星标用来收藏或取消收藏模型。收藏保存在当前浏览器里，弹窗右下角提示「收藏的模型置顶，并加入快捷菜单」。
- **记住每个模型的推理等级**：在宿主的「推理等级」列表里选择档位。从快捷选择器或弹窗切回该模型时，插件恢复浏览器保存的档位。选择默认档位会清除该模型的记忆，已保存的档位不再可用时也会使用默认档。
- **元信息一行说清**：模型名下面一行写供应商、上下文窗口、是否支持思考、是否支持图片输入。
- **失败与加载都有交代**：加载中一行文字、加载失败一行文字带「重新加载」、提交被拒弹出提示气泡并留在弹窗里，好让用户换一个。

## 安装与开关

```bash
dsh plugin --profile web add @lynn123411/dsh-model-submenu
```

这条命令把包名写进 profile 的 `dependencies`，并登记进 `dsh.profile.bundles`；包内 `cordis.patch.yml` 随之插入一条根层行（`id: lynn-model-submenu`），这一行同时承载两个半边。行不写 `config`——写了当场抛，免得拼错的行静默什么都不注册。

开关在插件页「已安装插件」里本插件那一行。关掉后，输入框恢复 DSH 的原生模型选择入口。

## 配置

本插件没有可调字段，插件页上没有配置卡。它自己的状态存在浏览器本地，整台浏览器共用：

| 键 | 内容 |
| --- | --- |
| `dsh-model-submenu.favorites` | 收藏的模型（供应商 id + 模型 id 的列表），收藏的排在列表前面 |
| `dsh-model-submenu.efforts` | 每个模型上次选的推理等级，按供应商 id + 模型 id 记 |

两个键都按「读不出来就当空表」处理：隐私模式下属性读取会抛、手改坏的值解析不了，都退回空表而不是让菜单坏掉。

## 实现

### 装配

宿主渲染模型菜单是 `{open && createPortal(...)}`：菜单一关，整棵子树卸载。模型菜单、工具栏入口和弹窗共用一个 store，传递要为哪个会话打开弹窗。

| 贡献 | 槽位 | 职责 |
| --- | --- | --- |
| `ModelMenuBridge` | `conversation.input.model.options`（list，`id: model-menu-bridge`） | 通过宿主的 `openPane()` 打开快捷选择器，在模型行末尾放独立的弹窗按钮 |
| `QuickModels` | `conversation.input.model.pane`（keyed，`key: lynn-quick-models`） | 在宿主菜单内按供应商列出当前模型与仍可用的收藏。选中时通过宿主提交模型并恢复记忆档位，底部按钮打开完整弹窗 |
| `ModelPickerHost` | `conversation.input.overlay`（list，`id: model-picker`） | 读取会话已生效的推理等级并记忆，store 指向本会话时渲染弹窗，处理收藏和模型提交 |
| `ModelPickerFallback` | `conversation.input.right`（list，`id: model-picker-fallback`） | 当前模型未选定或不在目录时显示「浏览模型」。此时宿主触发按钮会直接进入原生模型列表，跳过根菜单与 options 槽。 |

`picker-state.ts` 的 store 只有 `open` / `close` / `getSnapshot` / `subscribe` 四个动作，重复 open 同一会话不重复通知。这一形态与宿主自己的 `ui-commands`（`PopupSelectController` + `PopupSelectView`）一致。CSS Modules 构建时导出类名和样式文本，客户端启用时插入样式表。停用时由 Cordis effect 清理这次启用创建的样式节点。

完整选择器使用宿主 `Modal` 管理焦点、Esc 和遮罩。插件的正文纵向排列搜索、供应商标签、模型列表和底部提示。CSS 通过 `contentClassName` 和选择器自己的正文类定位布局，列表使用剩余高度并独立纵向滚动。

客户端半边声明的服务（`dsh.client.inject`）：`@deepseek-ai/dsh-api-remotes`、`@deepseek-ai/dsh-client-locale`、`@deepseek-ai/dsh-client-ui-conversation`、`@deepseek-ai/dsh-client-ui-model-selection`、`@deepseek-ai/dsh-client-ui-settings`、`@deepseek-ai/dsh-client-ui-slots`。少声明一个不会报错，只会让插件在页面里消失。

客户端半边读的 cordis 服务（源码 `src/client/index.ts` 的 `inject`）与上面是两层声明，缺一层整条 loader entry 静默变 failed：`configForms` 提供设置页那份共享缓存，`remote` 与 `remote.llm` 回答每个供应商的设置在哪个命名空间，`remote.session` 与 `modelDirectories` 供模型目录，`sessions` 判断子代理会话，`slots` 与 `locale` 各自是本插件的贡献与文案。

### 模型行与原生菜单

`ModelMenuBridge` 在宿主菜单面板中识别第一行模型按钮。点击这行时打开快捷选择器，行末的独立箭头打开完整弹窗。`data-model-menu-pane` 让关闭快捷选择器时焦点回到模型行。宿主继续管理根菜单及其他插件的菜单项，也负责推理等级的界面、默认档和输入框里的档位显示。

### 元信息只写有把握的

一般供应商的上下文窗口和图片输入来自宿主设置页的共享数据。上下文窗口取模型声明的值，图片输入可沿用供应商的默认模态。首次读取供应商目录失败时，连接恢复、设置更新或重新加载模型选择器都会触发重读。

DeepSeek 账号提供的模型从宿主 `llm.resolveModelInfo` 读取元信息。模型覆盖按字段生效，只改上下文窗口时会保留图片输入能力。完整选择器打开后，宿主的连接、模型或设置更新也会刷新数据。无法确定的字段与明确不支持的图片输入都会省略。

## 模型体验

本插件不改工具面、不注入提示：模型看到的工具清单与会话上下文与不装它时一样，变的只是会话当前用的模型与推理等级。

模型切换经宿主 `select` 提交，成功后关闭选择器。点击当前模型会直接关闭，提交失败时显示提示。

## 限制

- **依赖宿主根菜单的 DOM 形状**：模型行识别失败时，点击仍会打开宿主的原生模型列表。
- **收藏与推理等级存在当前浏览器**：换浏览器或清掉站点数据后需要重新设置。
- **缺少信息时省略对应字段**：上下文窗口、思考能力和图片输入随模型目录提供的信息显示。
- **子代理会话不可选时整块不渲染**：弹窗只对可选会话出现。

## 验证

```sh
cd plugins/dsh-model-submenu && pnpm check
```

`check` = `typecheck` + `build`（tsdown）+ `smoke` + `test` + `assert:lib-untracked`。

- `smoke-client.mjs`：按 Web shell 的方式装载构建产物 `lib/client.js`，核对服务声明、槽位贡献、宿主 `Modal`、中英字典和弹窗的共享 store。
- `test-favorites.mjs`：收藏表的键名、读写、坏值降级、跨供应商靠前排序。
- `test-facts.mjs`：供应商目录失败后恢复、设置地址变化、停用后的清理、账号模型宿主来源和单字段覆盖，以及缺字段时的显示行为。
- `test-commit.mjs`：点模型立即提交、已选中的模型不重复提交、记住的档位不在可选档里时不强塞。
- `test-rows.mjs`：目录拍平、标签页派生、搜索的两把钥匙。
- `test-effort-memory.mjs`：按模型记档位，切走再切回来恢复的是这个模型自己的那一档。
- `test-render.mjs`：核对快捷与完整选择器的入口、布局、模型提交、收藏、宿主推理等级交互和停用清理。
- `assert:lib-untracked`：`lib/` 是构建产物镜像，不入 git。

在浏览器打开输入框的模型菜单。点击第一行主体，确认快捷选择器只显示当前模型和收藏、当前模型只出现一次，再点底部「浏览全部模型」打开弹窗。重新打开模型菜单，分别用鼠标悬停和键盘聚焦右侧箭头，确认显示「浏览全部模型」。激活箭头也应打开弹窗。模型超出一页时滚动列表，确认搜索框、供应商标签和底部提示保持可见。当前模型缺失时，可点输入框工具栏的「浏览模型」打开完整弹窗。

打开「推理等级」，确认宿主列表可以选择具体档位和默认档，按 Esc 可以返回根菜单。选择一个具体档位，切换到另一个模型，再从快捷选择器或弹窗切回来，确认恢复上次使用的档位。选择默认档后重复切换，确认该模型使用默认档。
