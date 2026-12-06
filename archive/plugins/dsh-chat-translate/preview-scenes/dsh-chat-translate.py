#!/usr/bin/env python3
"""同一段离线地图检查的英文原文与中文译文。正文及提示气泡取自 AssistantStepView 的渲染读数。"""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(ROOT / "tools/preview-svg"))
from gen import load_fonts, text_width
from ui import line, path, rect, text


zh = "--zh" in sys.argv
ink = "#0F1115"
caption = "#81858C"
source_x, translated_x = 40, 360
body_y = 117
pointer_x, pointer_y = translated_x - 8, body_y + 15
hint = "查看原文" if zh else "Show the original"
hint_condense = 1 if zh else 0.984

load_fonts(ROOT / "tmp/preview-svg/fonts")
hint_x = pointer_x + 12
hint_width = text_width(hint, 13, 400, hint_condense) + 14

lead = "Next:"
lead_width = text_width(lead, 14, 600, 1.018)
elements = [
    text("原文" if zh else "Original", source_x, 85, 13, caption),
    text("译文" if zh else "Translation", translated_x, 85, 13, caption),
    line(320, 71, 320, 229, "#EAECEF"),
    text("Offline map checks", source_x, body_y, 14, ink, 600, condense=1.02),
    text("The trail layer is cached for offline use.", source_x, body_y + 40, 14, ink),
    text(lead, source_x, body_y + 80, 14, ink, 600, condense=1.018),
    text(" turn on airplane mode, then", source_x + lead_width, body_y + 80, 14, ink, condense=0.962),
    text("reopen the map to check the contours.", source_x, body_y + 104, 14, ink, condense=0.993),
    text("检查离线地图", translated_x, body_y, 14, ink, 600),
    text("步道图层已缓存，可以离线查看。", translated_x, body_y + 40, 14, ink),
    text("下一步：", translated_x, body_y + 80, 14, ink, 600),
    text("开启飞行模式，重新打开地图，", translated_x + 56, body_y + 80, 14, ink),
    text("检查等高线是否正常显示。", translated_x, body_y + 104, 14, ink),
    rect(hint_x, pointer_y - 13, round(hint_width, 2), 26, r=8, fill="#2C2C2E"),
    text(hint, hint_x + 7, pointer_y + 5, 13, "#FFFFFF", condense=hint_condense),
    path(
        f"M{pointer_x} {pointer_y} c-1 0-1.5.8-1.5 1.6v7l-1.6-1.3"
        "c-1.5-1-2.8.5-1.8 1.8l4 5.4c.5.7 1.2 1 2 1"
        "h5c1.8 0 3-1.5 3-3.3v-4.8c0-1.5-2.2-1.9-2.6-.5"
        "c-.2-1.7-2.3-2-2.8-.4-.4-1.6-2.4-1.7-2.8-.2v-4.7"
        "c0-.9-.7-1.6-1.8-1.6Z",
        stroke=ink, strokeWidth=1, fill="#FFFFFF", linejoin="round",
    ),
]

print(json.dumps({
    "source": Path(__file__).resolve().relative_to(ROOT).as_posix(),
    "width": 640,
    "height": 300,
    "elements": elements,
}, ensure_ascii=False))
