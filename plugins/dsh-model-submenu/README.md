# @lynn123411/dsh-model-submenu

在输入框的模型菜单中点「模型」，可从当前模型、最近使用和收藏中快速选择；从快捷面板底部「浏览全部模型」进入完整弹窗，可跨供应商搜索和收藏模型。推理等级在 DSH 的原生菜单里选择，插件在切换模型时恢复各模型上次使用的档位。

## 概述

- **快捷选择和完整目录**：模型菜单默认接管原生「模型」行，点击打开快捷选择器（宿主结构不符或接管抛异常时回退为独立的「快捷切换模型」行）。快捷选择器列出当前模型、仍在目录中的收藏，以及最近成功切换过的模型；底部「浏览全部模型」打开包含搜索和供应商标签页的完整弹窗。「全部」标签浏览时首屏渲染 80 行，滚动到底或点「显示更多」继续加载，搜索或切换供应商标签直接展示完整匹配结果。
- **最近使用**：每次成功切换模型后（包括从官方模型入口和 `/model` 切换），把该模型记到当前浏览器本地（去重置顶、最多 5 个）。快捷选择器在收藏之前显示「最近使用」分组，并过滤掉当前模型、已收藏的模型和已经不在目录中的记录。
- **收藏靠前**：每行右侧的星标用来收藏或取消收藏模型。收藏保存在当前浏览器里，弹窗右下角提示「收藏的模型置顶，并加入快捷菜单」。
- **记住每个模型的推理等级**：在宿主的「推理等级」列表里选择档位。从快捷选择器或弹窗切回该模型时，插件恢复浏览器保存的档位。只有你在宿主的「推理等级」里实际换档才写记忆；切换模型本身不会用宿主给的默认档覆盖已有记忆。选择默认档位会清除该模型的记忆；已保存档位不再可用或已被宿主隐藏时（如 DeepSeek 路由的非默认 `off`）回退该模型的默认档。快捷列表行会在模型名右侧显示本次将恢复的推理档位名（仅当记忆档位有效且不等于默认档时）。
- **元信息一行说清**：模型名与 badge 位于同一横向首行（模型名可省略、badge 不压缩），下面一行写供应商、上下文窗口、是否支持思考、是否支持图片输入；快捷选择器的收藏和最近使用行在模型名下方显示供应商名，按供应商分组的行不重复显示；行按钮自身保留完整模型名的 `title`。
- **失败与加载都有交代**：快捷选择器与完整弹窗共用加载、失败和供应商失败提示；加载中一行文字、加载失败一行文字带「重新加载」、提交被拒弹出提示气泡并留在弹窗里，好让用户换一个。
- **显式清理失效记录**：完整目录成功加载且没有供应商加载失败时，若收藏、档位记忆或最近使用里还有不在目录中的模型，弹窗页脚会显示「清理失效记录（N）」。只有点击才会把过滤后的记录写回本地存储，加载中或出错时不会自动删除。
- **标签页键盘可用**：完整弹窗的供应商标签页使用 roving tabindex（只有选中标签可 Tab 进入），支持左右方向键、Home 和 End 切换，模型列表带 `tabpanel` 语义并与当前标签关联。

## 安装与开关

```bash
dsh plugin --profile web add @lynn123411/dsh-model-submenu
```

这条命令把包名写进 profile 的 `dependencies`，并登记进 `dsh.profile.bundles`；包内 `cordis.patch.yml` 随之插入一条根层行（`id: lynn-model-submenu`），这一行同时承载两个半边。行不写 `config`——写了当场抛，免得拼错的行静默什么都不注册。

开关在插件页「已安装插件」里本插件那一行。

## 配置

本插件没有可调字段，插件页上没有配置卡。它自己的状态存在浏览器本地，整台浏览器共用：

| 键 | 内容 |
| --- | --- |
| `dsh-model-submenu.favorites` | 收藏的模型（供应商 id + 模型 id 的列表），收藏的排在列表前面 |
| `dsh-model-submenu.efforts` | 每个模型上次选的推理等级，按供应商 id + 模型 id 记 |
| `dsh-model-submenu.recent` | 最近成功切换的模型，按最近使用排序，最多 5 条 |

三个键都按「读不出来就当空表」处理：隐私模式下属性读取会抛、手改坏的值解析不了，都退回空表而不是让菜单坏掉。失效的收藏、档位和最近使用记录不会自动删除；目录状态为 ready、无整体错误且无供应商加载失败时，可在完整弹窗页脚点「清理失效记录（N）」手动清理（三种记录一起过滤，N 为三者中失效记录的总数）。

## 实现

### 装配

宿主渲染模型菜单是 `{open && createPortal(...)}`：菜单一关，整棵子树卸载。模型菜单、工具栏入口和弹窗共用一个 store，传递要为哪个会话打开弹窗。

| 贡献 | 槽位 | 职责 |
| --- | --- | --- |
| `ModelMenuBridge` | `conversation.input.model.options`（list，`id: model-quick-selection`） | 默认接管原生「模型」入口：把该行点击重定向到快捷选择；仅在短暂 DOM 就绪重试后仍找不到唯一原生行或接管安装抛错时，回退渲染独立的 `QuickModelsOption` 行 |
| `QuickModels` | `conversation.input.model.pane`（keyed，`key: lynn-quick-models`） | 在宿主菜单内列出当前模型、最近使用与仍可用的收藏；失败态带重试，选中时经共享逻辑提交模型并恢复/记忆档位，底部按钮打开完整弹窗 |
| `ModelPickerHost` | `conversation.input.overlay`（list，`id: model-picker`） | 读取会话已生效的推理等级并记忆，store 指向本会话时渲染弹窗，处理收藏、失效清理与模型提交 |

`picker-state.ts` 的 store 只有 `open` / `close` / `getSnapshot` / `subscribe` 四个动作（`open` 只接收 `sessionId`），重复 open 同一会话不重复通知。这一形态与宿主自己的 `ui-commands`（`PopupSelectController` + `PopupSelectView`）一致。CSS Modules 构建时导出类名和样式文本，客户端启用时插入样式表。停用时由 Cordis effect 清理这次启用创建的样式节点。

完整选择器使用宿主 `Modal` 管理焦点、Esc 和遮罩。插件的正文纵向排列搜索、供应商标签、模型列表和底部提示。CSS 通过 `contentClassName` 配合 `.pickerContent > div:has(> .pickerBody)` 精确清除宿主 `.body` 的 `padding` 与 `margin-top`，不污染全局 Modal：搜索容器 `padding: 0 24px 12px`（Input 宽 100%），标签容器 `padding: 0 14px` 且底部分隔线全宽贯通（配合标签按钮 `6px 10px` 使首标签文字对齐 24px），列表 `padding: 8px 24px` 并独立纵向滚动，页脚 `padding: 10px 24px` 且顶部分隔线全宽。行按钮 `min-height: 38px; padding: 4px 8px`，模型名 `13px/18px` 主色、元信息 `12px/16px` 三级色；收藏星标未收藏时 `opacity: 0.45`，行 hover、focus-within、focus-visible 或触摸设备（`hover: none`）下为 1，已收藏恒为 1。

客户端半边的模块预加载声明（`dsh.client.inject`）：`@deepseek-ai/dsh-api-remotes`、`@deepseek-ai/dsh-client-locale`、`@deepseek-ai/dsh-client-ui-conversation`、`@deepseek-ai/dsh-client-ui-model-selection`、`@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-client-ui-slots`。少声明一个不会报错，只会让插件在页面里消失。`ui-primitives` 是宿主平台共享模块，在 `tsdown.config.ts` 中 external、只放 `devDependencies`；`ui-settings` 无运行时引用，不声明。

客户端半边读的 cordis 服务（源码 `src/client/index.ts` 的 `inject`）与上面是两层声明，缺一层整条 loader entry 静默变 failed：`remote` 监听宿主模型目录与适配器的更新事件，`modelDirectories` 供模型目录，`sessions` 判断子代理会话，`slots` 与 `locale` 各自是本插件的贡献与文案。

### 快捷入口与原生菜单

根菜单通过 `conversation.input.model.options` 槽位注册 `ModelMenuBridge`。正常情况下它在 layout effect 中寻找唯一带 `data-provider-id` / `data-model-id` 原生值的「模型」行，给它写入 `data-model-menu-pane` 与 `aria-haspopup`，用捕获阶段点击监听把默认动作重定向到快捷选择 pane。接管只改「模型」行，不动「推理等级」行，也不新增独立根菜单行或右侧小箭头；卸载时恢复所有改过的属性。

新开菜单时若原生行尚未出现，bridge 用 `MutationObserver` 与下一帧重试，并保留约 120ms 的短暂 DOM 就绪等待窗口，期间不提前退化；窗口内等到唯一原生行即完成接管。只有窗口结束仍找不到唯一原生行，或接管安装抛异常（会先撤销已做的改动），才回退为独立的 `QuickModelsOption` 行。原生行在接管成功后带有 `data-model-menu-pane`，宿主从快捷选择器按 Esc 返回根菜单时会把焦点还给它。完整弹窗通过快捷面板底部的「浏览全部模型」打开，保留弹窗内搜索与浏览全部。

### 共享提交、档位与最近使用

`selection.ts` 的 `commitSelection` 收拢了快捷菜单与完整弹窗的提交路径：检查 `locked` / 目录 pending → 用 `planModelCommit` 决定是否切换以及携带哪个记住的档位 → 调宿主 `select` → 成功时写回该模型的档位记忆和最近使用（去重置顶、最多 5 条），再在入口仍活跃时关闭；失败时映射 `session/writer-held` 与通用错误码，通过入口自己的 `reportFailure` / Toast 显示。两处入口只提供各自的 `select`、`close` 与提示回调。从官方模型入口或 `/model` 成功切换时，`ModelPickerHost` 也会把当前模型写入最近使用。

失效清理使用 `favorites.ts` / `effort-memory.ts` / `recent.ts` 的纯过滤与写回函数：仅在目录 `status === 'ready'`、`error === null`、`failures` 为空且失效数大于 0 时渲染「清理失效记录（N）」；点击后按当前目录过滤收藏、档位记忆和最近使用，再把过滤结果写回三个本地存储键并更新界面。三个存储模块共用 `safe-storage.ts` 的 `readRows` / `writeRows` 与 `storageOf`，坏 JSON 与抛错的存储统一降级为空表。

### 会话可选范围与档位过滤

`model-policy.ts` 的 `modelSelectable` 与官方 `ui-model-selection` 判定一致：普通会话（无子代理地址）和 `mode === 'continuable'` 的 continuable 子代理可选模型，`one-shot` 与 `unknown` 子代理不开放；装配处的 `available`、目录加载与提交都按这一判定执行。

档位恢复与展示共用 `resolveEffortRestore` / `isEffortOffered`：官方 `ModelSelect` 对 `deepseek-account` 与 `deepseek-official` 隐藏非默认档 `off`，本插件恢复记忆档位时同样过滤，记忆档位被隐藏或不在模型 `efforts` 中时回退 `defaultEffort`（`defaultEffort` 自身就是 `off` 时仍合法）。`QuickModels` 监听 `storage` 同步档位记忆，当某行记忆档位在该模型 `reasoning.efforts` 中、可恢复且不等于 `defaultEffort` 时，在模型名后、勾选前渲染 `level.name`（`flex: none; max-width: 64px` 省略号、11px 三级色、`margin-inline-start: auto`），行高仍保持 `min-height: 34px`。

### 模型行：标签页与元信息

模型行的模型名与 badge 位于同一个横向首行容器（模型名 `min-width: 0` 可省略号，badge `flex: none`），元信息在其下方第二行；行按钮自身保留完整模型名的 `title` 与可访问文本。

供应商标签页实现 ARIA tabs 键盘模式：只有当前标签 `tabIndex=0`，其余为 `-1`；`tablist` 处理左/右方向键（循环）、Home 与 End，切换时聚焦新标签；列表容器为 `role="tabpanel"`，用 `aria-labelledby` 指向当前标签，标签的 `aria-controls` 指向该面板。

所有供应商的模型元信息都由宿主 `llm.resolveModelInfo` 解析：客户端向宿主的 model-facts 路由一次请求当前目录的全部模型，返回上下文窗口与图片输入。模型覆盖按字段生效；无法确定的字段与明确不支持的图片输入都会省略。完整选择器打开、连接恢复或宿主的模型与适配器更新都会触发重读。

## 模型体验

本插件不改工具面、不注入提示：模型看到的工具清单与会话上下文与不装它时一样，变的只是会话当前用的模型与推理等级。

模型切换经宿主 `select` 提交，成功后关闭选择器。点击当前模型会直接关闭，提交失败时显示提示。

## 限制

- **收藏、推理等级与最近使用存在当前浏览器**：换浏览器或清掉站点数据后需要重新设置；最近使用最多保留 5 条。
- **缺少信息时省略对应字段**：上下文窗口、思考能力和图片输入随模型目录提供的信息显示。
- **按宿主规则判定会话是否可选**：普通会话与 continuable 子代理可切换模型；`one-shot`、`unknown` 等其余子代理会话不渲染入口与弹窗。
- **宿主结构变化时可能回退独立入口**：原生「模型」行的接管依赖宿主当前根菜单 DOM；短暂重试后仍无法唯一识别（或安装抛异常）时，插件会显示独立的「快捷切换模型」行而不是失效，此时原生「模型」行仍保持宿主动作。
- **失效清理只在目录完整加载后出现**：加载中、整体失败或有供应商局部失败时隐藏，以免把暂时没加载出来的模型误删。

## 验证

```sh
cd plugins/dsh-model-submenu && pnpm check
```

`check` = `typecheck` + `build`（tsdown）+ `smoke` + `test` + `assert:lib-untracked`。

- `smoke-client.mjs`：按 Web shell 的方式装载构建产物 `lib/client.js`，核对服务声明、槽位贡献、宿主 `Modal`、中英字典和弹窗的共享 store；同时确认产物包含原生行接管的 anchor CSS，且没有模型信息悬停层的残留。
- `test-favorites.mjs`：收藏表的键名、读写、坏值降级、跨供应商靠前排序，以及失效收藏过滤与写回。
- `test-facts.mjs`：宿主 model-facts 路由按 provider 并发拉取模型列表、并发解析 `llm.resolveModelInfo` 的结果顺序、单供应商/单模型失败隔离、鉴权与卸载注销、客户端读取缓存与刷新，以及缺字段时的显示行为。
- `test-commit.mjs`：点模型立即提交、已选中的模型不重复提交、记住的档位不在可选档里或宿主隐藏时回退默认档、`modelSelectable` 判定、快捷行档位标签计算；`commitSelection` 的锁/pending 守卫、成功写回档位与最近使用、错误码映射、失活后的静默与关闭。
- `test-recent.mjs`：最近使用表的键名、去重置顶、封顶 5 条、失效过滤与写回。
- `test-safe-storage.mjs`：共享存储读写的坏 JSON、坏存储、缺失存储降级与 `storageOf`。
- `test-rows.mjs`：目录拍平、标签页派生、搜索的两把钥匙。
- `test-effort-memory.mjs`：按模型记档位，切走再切回来恢复的是这个模型自己的那一档；失效档位过滤与写回。
- `test-render.mjs`：核对原生模型行默认接管、延迟就绪重试、结构不符/多候选/安装异常回退独立入口、底部「浏览全部模型」触发与锁定/pending 禁用、24px 网格与行字号/星标样式、「全部」首屏 80 行增量与搜索完整可达、快捷行记忆档位标签与存储同步、模型名与 badge 同行布局、快捷菜单加载/失败/重试三态、标签页键盘与 tabpanel 语义、切换标签/搜索的滚动复位、失效标签回退、跨会话与跨标签存储同步、失效清理入口（有供应商失败时隐藏）、最近使用分组、收藏、宿主推理等级交互、弹窗页脚不含 Esc 提示以及停用清理。
- `assert:lib-untracked`：`lib/` 是构建产物镜像，不入 git。

在浏览器打开输入框的模型菜单。确认点原生「模型」行进入快捷选择器，从快捷面板底部「浏览全部模型」打开完整弹窗；「推理等级」行仍保持宿主动作。当前模型应只出现一次，最近使用和收藏仅显示仍在目录中的模型。按 Esc 确认焦点回到原生「模型」行。在完整弹窗中确认带 badge 的模型名与蓝色胶囊位于同一行；模型超出一页时滚动列表，确认搜索框、供应商标签和底部收藏说明保持可见；用左右方向键/Home/End 在供应商标签间切换。模型较多时在「全部」标签确认首屏只铺出一部分、滚动到底或点「显示更多」继续加载，输入搜索词后直接得到完整匹配结果。

打开「推理等级」，确认宿主列表可以选择具体档位和默认档，按 Esc 可以返回根菜单。选择一个具体档位，切换到另一个模型，再从快捷选择器或弹窗切回来，确认恢复上次使用的档位。选择默认档后重复切换，确认该模型使用默认档。切换到另一个模型后重新打开快捷选择器，确认「最近使用」分组把它置顶且不与当前/收藏重复。
