"""用仓库随附的字体和现有路径渲染器生成四组插件页示例。"""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "tools/preview-svg"))
from gen import FONTS, TTFont, render
from ui import circle, line, path, rect, text as label


def text(value, x, y, size, color, weight=400, anchor="start"):
    if value.isascii() and weight <= 700:
        weight = 600
    return label(value, x, y, size, color, weight, anchor)

INK, GRAY, BLUE = "#16181D", "#727984", "#416BE8"
PANEL, RULE = "#F4F5F7", "#E6E8ED"


def conversation(zh):
    return [
        text("发布检查" if zh else "Release review", 68, 73, 19, INK, 500),
        text("对话" if zh else "Chat", 362, 72, 15, BLUE, 500),
        text("轨迹" if zh else "Trace", 436, 72, 15, GRAY),
        text("统计" if zh else "Stats", 518, 72, 15, GRAY),
        line(48, 91, 592, 91, RULE), line(360, 90, 398, 90, BLUE, 3, linecap="round"),
        text("回归测试" if zh else "Regression tests", 72, 137, 22, BLUE, 700),
        rect(72, 158, 496, 82, 16, PANEL, RULE),
        text("所有用例均已通过。" if zh else "All tests passed.", 94, 193, 17, INK),
        text("下一步检查移动端布局。" if zh else "Next, check the mobile layout.", 94, 219, 17, INK),
    ]


def sidebar(zh):
    items = [
        rect(48, 32, 230, 236, 16, "#F8F9FB"), line(278, 44, 278, 256, RULE),
        text("工作区" if zh else "Workspaces", 78, 77, 15, GRAY, 500),
        path("M224 59l14 14m-12-12-8 5-5 1 17 17 1-5 5-8m-15 5-9 9", INK, 1.6, linejoin="round"),
        rect(62, 94, 201, 44, 10, "#E9EDF4"), circle(244, 116, 4, GRAY),
        text("整理发布说明" if zh else "Release notes", 309, 87, 19, INK, 500),
        rect(308, 179, 268, 64, 16, "#FFF", RULE),
        circle(547, 211, 15, "#E9EBEF"), path("M547 218v-14m-6 6 6-6 6 6", "#FFF", 2),
    ]
    for y, label in zip([116, 164, 212], ["my-dsh", "docs", "website"]):
        items += [path(f"M79 {y-7}h7l3 3h9v12H79z", GRAY, 1.5, linejoin="round"),
                  text(label, 111, y+6, 17, INK)]
    return items


def creator(zh):
    return [
        rect(267, 58, 302, 46, 18, PANEL),
        text("并行检查三个模块" if zh else "Check three modules in parallel", 418, 87, 16, INK, anchor="middle"),
        path("M83 137l-7 7 7 7m14-14 7 7-7 7m-5-16-5 18", GRAY, 1.8, linecap="round"),
        text("run_code", 117, 150, 17, INK, 500),
        rect(74, 183, 492, 40, 9, PANEL),
        path("M89 198l5 5-5 5", GRAY, 1.6, linecap="round", linejoin="round"),
        text("模块检查" if zh else "Module checks", 108, 209, 16, INK, 500),
        circle(192 if zh else 235, 203, 1.5, GRAY),
        text("3", 205 if zh else 248, 209, 16, GRAY),
        text("个成员" if zh else "members", 219 if zh else 262, 209, 16, GRAY),
        circle(493 if zh else 482, 203, 4, BLUE),
        text("运行中" if zh else "Running", 550, 208, 14, GRAY, anchor="end"),
    ]


def fonts(zh):
    return [
        rect(304, 52, 256, 42, 17, PANEL),
        text("怎么输出一句问候？" if zh else "How do I print a greeting?", 432, 79, 16, INK, 500 if zh else 600, "middle"),
        text("试试这行代码。" if zh else "Try this line of code.", 80, 150, 26, INK, 750 if zh else 800),
        rect(80, 178, 480, 62, 14, PANEL),
        text('print("Hello, world!")', 104, 216, 18, INK, 900),
    ]


def generate():
    assets = ROOT / "plugins/dsh-claude-fonts/assets/fonts"
    for weight, name in [(400, "NotoSansSC-Regular.woff2"), (500, "NotoSansSC-Medium.woff2"),
                         (700, "NotoSansSC-Bold.woff2"), (600, "AnthropicSansWebText.ttf"),
                         (750, "NotoSerifSC-Medium.woff2"), (800, "AnthropicSerifWebText.ttf"), (900, "AnthropicMonoWeb.ttf")]:
        font = TTFont(assets / name)
        FONTS[weight] = (font["head"].unitsPerEm, font.getBestCmap(), font.getGlyphSet(), font["hmtx"])
    for name, draw in [("native-plus", conversation), ("sidebar-plus", sidebar),
                       ("creator-run-code", creator), ("claude-fonts", fonts)]:
        for zh in [False, True]:
            elements = [rect(0, 0, 640, 300, 12, "#F3F5FA"), rect(48, 32, 544, 236, 16, "#FFF", RULE)]
            elements.extend(draw(zh))
            svg = [f"<!-- preview-svg: {Path(__file__).resolve().relative_to(ROOT)} -->",
                   '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="300" viewBox="0 0 640 300" fill="none">',
                   *map(render, elements), "</svg>"]
            target = ROOT / f"plugins/dsh-{name}/docs" / ("preview.zh.svg" if zh else "preview.svg")
            target.write_text("\n".join(svg) + "\n", encoding="utf-8")


if __name__ == "__main__":
    generate()
