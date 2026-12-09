#!/usr/bin/env python3
"""检查发布说明链接时，摘要汇报以蓝色散文穿插在对话的步骤组之间。"""

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from gen import load_fonts, text_width
from ui import circle, line, path, rect, text


def build_scene(zh):
    ink = "#0F1115"
    muted = "#81858C"
    blue = "#4176E6"
    prompt, first_group, first_title, second_group, second_title = (
        ("检查一下发布说明里的链接。", "读取了 2 个文件", "发现 3 条失效链接",
         "搜索了 2 次", "已找到两篇文档的新地址")
        if zh else
        ("Check the links in the release notes.", "Read 2 files", "Found three broken links",
         "Searched 2 times", "Found the new addresses for both pages")
    )
    text_x = 86
    bubble_width = text_width(prompt, 14, 400, 1) + 32
    elements = [
        rect(32, 24, 576, 252, r=20, fill="#FFFFFF", stroke="#E4E7EC"),
        rect(576 - bubble_width, 54, bubble_width, 38, r=16, fill="#F3F4F6"),
        text(prompt, 560, 78, 14, ink, anchor="end"),
        path("M67 117h10v8H67z M67 119h10 M69 117v-2h6v2", muted, 1.1, linejoin="round"),
        text(first_group, text_x, 125, 13, muted),
        text(first_title, text_x, 161, 14, blue, 600),
        circle(71, 208, 3.9, stroke=muted, strokeWidth=1.2),
        path("M74 211l3.6 3.6", muted, 1.2, linecap="round"),
        text(second_group, text_x, 214, 13, muted),
        text(second_title, text_x, 250, 14, blue, 600),
    ]
    return {"source": "tools/preview-svg/examples/notify-user.py", "width": 640,
            "height": 300, "background": "#F7F8FA", "elements": elements}


if __name__ == "__main__":
    load_fonts(Path(__file__).resolve().parents[3] / "tmp/preview-svg/fonts")
    print(json.dumps(build_scene("--zh" in sys.argv), ensure_ascii=False))
