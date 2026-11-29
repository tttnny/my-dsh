#!/usr/bin/env python3
"""离线地图提问表单。布局取自 GrillingFormTail 的实测，包含推荐项、自填回答与导入按钮。"""
import json
import sys
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from gen import load_fonts, text_width
from ui import circle, line, path, rect, text


zh = "--zh" in sys.argv
ink = "#0F1115"
secondary = "#81858C"
caption = "#ADB2B8"
border = "#D6D6D6"
load_fonts(Path(__file__).resolve().parents[3] / "tmp/preview-svg/fonts")


def icon_path(commands, x, y, color, scale=1):
    """把宿主 ui-primitives 的 16×16 图标路径放到控件的实测位置。"""
    pen = SVGPathPen(None, ntos=lambda v: f"{v:.2f}")
    parse_path(commands, TransformPen(pen, (scale, 0, 0, scale, x, y)))
    return path(pen.getCommands(), stroke=color)


def branch_icon(x, y):
    return [
        icon_path(
            "M1.01503 8.0001L5.6964 8.0001C6.41913 8.0001 6.78049 8.0001 7.12115 7.91951"
            "C7.4232 7.84804 7.71233 7.73014 7.97821 7.57C8.27809 7.38939 8.5364 7.13669 9.05303 6.63129L11.3281 4.40564"
            "M1.01221 7.9999L5.6964 7.9999C6.41913 7.9999 6.78049 7.9999 7.12115 8.08049"
            "C7.4232 8.15196 7.71233 8.26986 7.97821 8.43C8.27809 8.61061 8.5364 8.86331 9.05303 9.36871L11.3281 11.5944",
            x, y, secondary,
        ),
        circle(x + 12.4502, y + 3.3079, 1.56962, stroke=secondary),
        circle(x + 12.4502, y + 12.6921, 1.56962, stroke=secondary),
    ]


def import_icon(x, y):
    return [icon_path(
        "M8 1.95317V10.0469M4.25 6.29688L8 10.0469L11.75 6.29688"
        "M1.5 10.0469V13.158C1.5 13.3937 1.60536 13.6198 1.79289 13.7865"
        "C1.98043 13.9532 2.23478 14.0469 2.5 14.0469H13.5"
        "C13.7652 14.0469 14.0196 13.9532 14.2071 13.7865C14.3946 13.6198 14.5 13.3937 14.5 13.158V10.0469",
        x, y, secondary,
    )]


def footer_button(label, right, condense, icon):
    width = text_width(label, 12, 400, condense) + 41
    x = round(right - width, 2)
    return x, [
        rect(x + 0.25, 256.75, round(width - 0.5, 2), 27.5, 8, stroke="#E0E0E0", strokeWidth=0.5),
        *icon(x + 10.5, 262.5),
        text(label, x + 30.5, 274.5, 12, ink, condense=condense),
    ]


question_type = "多选" if zh else "Multiple choice"
type_condense = 1 if zh else 0.986
question_x = 68 + text_width(question_type, 14, 400, type_condense)
recommended_option = "步道和等高线" if zh else "Trails and contour lines"
option_condense = 1 if zh else 0.977
badge_x = 74 + text_width(recommended_option, 14, 400, option_condense)
badge = "推荐" if zh else "Recommended"
badge_width = 16 + text_width(badge, 11, 500, 1)
import_x, import_button = footer_button("导入输入框" if zh else "Import to composer", 600, 1 if zh else 0.925, import_icon)
_, fork_button = footer_button("从这里分叉" if zh else "Branch from here", import_x - 8, 1 if zh else 0.951, branch_icon)

elements = [
    text("已填 1 / 1 题" if zh else "1 / 1 answered", 40, 36, 13, secondary, condense=0.986 if zh else 0.969),
    text("1.", 40, 74, 14, caption, condense=1.087),
    text(question_type, 64, 74, 14, caption, condense=type_condense),
    text("离线地图要预存哪些内容？" if zh else "What should the offline map include?", question_x, 74, 14, ink, condense=1 if zh else 0.989),
    rect(40, 99, 16, 16, r=4, fill=ink),
    icon_path("M2.25 8.5L5.49732 11.7473C5.90519 12.1552 6.57263 12.1344 6.95426 11.7018L13.75 4", 41.5, 100.5, "#FFFFFF", 13 / 16),
    text(recommended_option, 66, 112, 14, ink, condense=option_condense),
    rect(round(badge_x, 2), 98.5, round(badge_width, 2), 19, r=9.5, fill="#ECF1FD"),
    text(badge, badge_x + 8, 112, 11, "#4176E6", 500),
    rect(40.5, 144, 15, 15, r=3.5, fill="#FFFFFF", stroke=border),
    text("饮水点和避难所" if zh else "Water sources and shelters", 66, 156.5, 14, ink, condense=1 if zh else 1.005),
    rect(40.25, 179.75, 559.5, 60.5, r=12, fill="#FFFFFF", stroke=border, strokeWidth=0.5),
    line(590.5, 237.5, 597.5, 230.5, "#656565", 0.75),
    line(594, 237.5, 597.5, 234, "#656565", 0.75),
    text("也请保留比例尺。" if zh else "Include the scale bar, too.", 48.5, 203, 14, ink, condense=1 if zh else 0.975),
    *fork_button,
    *import_button,
]

print(json.dumps({
    "source": "tools/preview-svg/examples/dsh-grilling-form.py",
    "width": 640,
    "height": 300,
    "elements": elements,
}, ensure_ascii=False))
