# 插件详情配图（`docs/preview.svg`）

先打开插件生效后的界面，确认功能、入口和结果。需要展示真实操作位置时，按下文「量、写、画、比」复刻局部界面。需要讲清功能价值或比较两种结果时，用下面的宿主风格示意图。

## 宿主风格示意图

制作前对照当前宿主的时间线、自动代码评审或会话搜索详情图。它们随 `@deepseek-ai/dsh-timeline`、`@deepseek-ai/dsh-experimental-auto-review`、`@deepseek-ai/dsh-experimental-session-search` 发布，配图位于包内 `docs/preview.svg` 和 `docs/preview.zh.svg`。

1. **上半区讲用途。** 左对齐放功能名、一句说人话的大标题和一行补充说明。宿主示例在 640×300 画布上左右约留 32 单位，正文示例从约 `y=115–135` 开始。用这些数字作起点，按内容调整。
2. **下半区演示一个场景。** 选择一组真实的关联结果，例如时间线的任务树和间隔报告、代码评审的触发和发现。一个主面板可以分栏，也可以摆两张有关系的卡片。保留能看懂操作与结果的控件名、状态和示例值。操作步骤、数据会发往哪里等信息写在 `meta.description`。
3. **用色区分层级和状态。** 浅冷色作为大底，深蓝灰作为正文。白色圆角卡片用细边线分层。蓝色强调当前选择或关键结果，状态色用于成功、提醒等含义。可借鉴时间线的圆角大底和功能名前的蓝色短竖线。用留白、对齐和字重区分主次。
4. **在实际详情页验收。** 用真实插件核对图里的操作和状态。分别确认中英文配图，在常规宽度和 390 像素窄屏检查主标题、关键结果和画面边缘。主题切换后也应可读。截图复刻按下文量尺寸，功能示意图核对事实和阅读顺序。

## 一、先选材：画效果，不画设置

| 该画 | 不该画 |
| --- | --- |
| 被操作的应用窗口、弹出的菜单、对话里多出来的卡片 | 插件页上的配置卡、设置项、安装状态卡 |
| 翻译后的正文、排版后的标题与表格 | 组件列表、来源信息、版本号 |

选材前先打开插件页看一眼：配图正下方紧接着显示的是什么？和它重复就换一处。

## 二、复刻界面时在只装本插件的 profile 里取图

插件之间会互相改界面：`dsh-model-submenu` 把「推理等级」换成滑块，`dsh-native-plus` 改正文行高与段距，`dsh-chat-translate` 改助手正文。在开发 profile 里截的图是**那套组合**的样子，不是读者单独装这一个插件时看到的样子。

```sh
dsh --profile prev-<name> --from-default-profile web web --help   # 建一份干净的 web profile
dsh plugin --profile prev-<name> add "link:<my-dsh>/plugins/dsh-<name>"
dsh --profile prev-<name> --port <端口> --no-open                  # 另起实例，别碰 3088 那个
```

端口按包分配，避免两个 agent 抢同一个。

## 三、量、写、画、比

1. **截图**：`node tools/gui-shot.mjs --url http://127.0.0.1:<端口>/ --login-file tmp/<pkg>/login.txt --eval "<打开目标界面的脚本>" --shot tmp/<pkg>/real.png`。`login.txt` 保存本次实例的单行启动入口，按 [工具规则](../../tools/README.md)「验证 Web 实例」处理。插件页本身用 `--plugin <插件标题>` 直接拍（它替你点侧栏「插件」、找卡片、进详情页、滚回顶部），不用自己写点击链。
2. **量**：同一次 `--eval` 里读 `getBoundingClientRect()` 与 `getComputedStyle()`，把每个元素的 x / y / 宽高、字号、行高、圆角、颜色、间距打成 JSON。坐标以父容器为基准记，不要目测。
3. **组件单独渲染**：只属于本插件的组件用 `node tools/ui-preview.mjs --pkg plugins/dsh-<name> --entry src/client/Xxx.tsx --mount Xxx --props tmp/<pkg>/props.mjs --shot tmp/<pkg>/component.png`，它用宿主真实样式表，且不受别的插件影响。
4. **写场景**：在 `tools/preview-svg/examples/<包目录名>.py` 写一份场景脚本（每个包一份，和配图一起进版本库，改图时改它），元素用 `tools/preview-svg/ui.py` 里的助手函数拼，坐标与颜色抄第 2、3 步的读数；`--zh` 出中文场景。
5. **生成**：`python3 tools/preview-svg/examples/<包目录名>.py > tmp/scene.json` 后 `python3 tools/preview-svg/gen.py --scene tmp/scene.json --out plugins/dsh-<name>/docs/preview.svg`。文字在生成时转成路径，不依赖浏览器字体。
6. **比对**：`"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --screenshot=tmp/<pkg>/mine.png --window-size=640,300 "file://$PWD/plugins/dsh-<name>/docs/preview.svg"`，再和真实截图裁出的同一区域同尺寸相减（PIL 一行 `ImageChops.difference`），逐行看差异。

位置与尺寸对齐到 0–1px，差异应主要落在字形边缘。整行错位或整块偏移时，回查坐标与尺寸。

## 四、跟着内容走的位置要算，不要写死

中英两版文字长度不同：光标、箭头、标注这类**跟着文字走**的位置，按各自语言的文字宽度算出来，别写死坐标。场景脚本里用同一份字体量宽度（`examples/dsh-kimi-cu.py` 的 `body_width()`），光标才会停在行尾而不是压在字上。

画布放不下时，等比缩放或换取景，**不能出现被裁断的半句话**。半句话比画得简单更糟，读者会当成坏图。

## 五、素材：插件自己的视觉元素从包里取

插件自带的图标、光标、徽标、装饰，从插件包或它包装的应用里取，不要凭印象画。位图素材量出尺寸与颜色后用路径重画，不能嵌进 SVG。

例：KimiCU 的虚拟光标在 `/Applications/KimiCU.app/Contents/Resources/kimi-cu_Overlay.bundle/`，`cursor.png` 是蓝色圆角三角（#56A4FF、白色粗描边），`cursor_halo.png` 是径向光晕。

## 六、字体

`gen.py` 从 `tmp/preview-svg/fonts/` 读 Noto Sans SC 的四份 OTF（SIL OFL）。缺了就下载一次：

```sh
mkdir -p tmp/preview-svg/fonts
for w in Light Regular Medium Bold; do
  curl -sL -o "tmp/preview-svg/fonts/NotoSansSC-$w.otf" \
    "https://github.com/notofonts/noto-cjk/raw/main/Sans/SubsetOTF/SC/NotoSansSC-$w.otf"
done
```

Noto 的拉丁字母比 macOS 的 PingFang 宽一点，长串英文用 `condense` 压回去（实测 `0.972` 对 13px 的模型名刚好）。

## 七、画布与文件

- 画布 640×300，`width="640" height="300" viewBox="0 0 640 300"`。
- 自包含：没有 `text`、`foreignObject`、`script`、`style`、动画元素与外部引用；文字全部转成路径。
- 首行带来源标记 `<!-- preview-svg: tools/preview-svg/examples/<包>.py -->`：`gen.py` 自动写，`assert-detail` 校验它指向的脚本存在。手改 SVG 会被拦下——要改图就改场景脚本再重新生成。
- 中英各一张，放在 `docs/` 下，与 `DETAIL.md` / `DETAIL.zh.md` 同目录；两份 `DETAIL` 的 alt 写清图里画了什么。
- 尺寸、成对关系与替代文字由 `node scripts/check/assert-detail.mjs` 检查；它查不了「画得像不像」，那一步只能靠比对。

## 八、收尾

- 停止本次取图启动的实例并确认端口释放，再删除本次创建的那个临时 profile。
- 为取图打开的应用窗口关掉，别留在用户桌面上。
