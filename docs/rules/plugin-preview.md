# 插件详情配图（`docs/preview.svg`）

声明了详情配图时，运行 `node scripts/check/assert-detail.mjs`，发布时按[产物与清单](./release.md#产物与清单)核对归档。仓库生成的图与对应的 `tools/preview-svg/examples/` 场景脚本一起维护。有对应场景脚本的 `docs/preview*.svg` 须保留生成器写入的来源标记。生成器入口见[工具索引](../../tools/README.md)。

设置页只需展示简介和配置时，各语言的 `meta.detail` 可以指向同一份空白 `docs/DETAIL.md`，避免回退显示包内的 README。空白详情同样需要随包发布。

取景时核对效果来自目标插件。实装画面混有其他插件的影响时，可以用已有的隔离页面，或只画本插件的效果。

重绘示意图时，先看目标宿主随 `dsh-doc` 提供的详情图模板，沿用它的底色、卡片、描边和强调色层级。到实装详情页核对浅色、深色和 390px 视口，确认图中文字在实际显示尺寸下可辨、边缘完整且无横向溢出。需要重复测量时用[仓库回归脚本](./plugin-ui.md#仓库的浏览器回归脚本)。任务明确要求像素比对时，按要求在相同尺寸下比较对应区域。

## 字体

现有生成器缺字体时，下载 Noto Sans SC（SIL OFL）到仓库的字体目录。

```sh
mkdir -p tmp/preview-svg/fonts
for w in Light Regular Medium Bold; do
  curl -fsSL -o "tmp/preview-svg/fonts/NotoSansSC-$w.otf" \
    "https://github.com/notofonts/noto-cjk/raw/main/Sans/SubsetOTF/SC/NotoSansSC-$w.otf"
done
```
