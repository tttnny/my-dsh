#!/usr/bin/env python3
"""Draw the macOS Calculator window from a live KimiCU multiplication run."""

import argparse
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ui import circle, line, path, rect, text


SOURCE = "tools/preview-svg/examples/dsh-kimi-cu.py"
WINDOW_X, WINDOW_Y, SCALE = 425, 32, 0.58
WINDOW_FILL, KEY_FILL, KEY_TEXT = "#252525", "#454545", "#FFFFFF"


def window_x(points):
    return round(WINDOW_X + points * SCALE, 2)


def window_y(points):
    return round(WINDOW_Y + points * SCALE, 2)


def recording_badge():
    # During binding, macOS replaces the traffic lights with a sharing badge.
    # The bound window capture shows a 66×20pt pill and a white screen/person glyph.
    x, y = window_x(42), window_y(21)
    return [
        rect(window_x(16), window_y(16), 38.28, 11.6, r=5.8, fill="url(#recordingFill)"),
        path(
            f"M{x + 7.8} {y + 1.2} v-.5 q0-.7-.7-.7 h-6.4 q-.7 0-.7.7 "
            "v4.6 q0 .7 .7 .7 h4.1",
            stroke="#FFFFFF", strokeWidth=0.9, linecap="round", linejoin="round",
        ),
        circle(x + 7.65, y + 2.8, 1.05, fill="#FFFFFF"),
        path(f"M{x + 5.45} {y + 6.3} c0-1.25 1.1-2.1 2.2-2.1 s2.2 .85 2.2 2.1 z",
             fill="#FFFFFF"),
    ]


def calculator():
    # KimiCU's window-local AX bounds are 230×408 points. The 460×816px
    # capture supplies the fills, glyph baselines and toolbar silhouettes.
    result = [
        rect(WINDOW_X, WINDOW_Y, round(230 * SCALE, 2), round(408 * SCALE, 2),
             r=14, fill=WINDOW_FILL,
             shadow={"dy": 8, "blur": 12, "color": "#253B6B", "opacity": 0.21}),
        text("128×24", window_x(219), window_y(80), 12, "#A3A3A3", anchor="end"),
        text("3,072", window_x(219), window_y(119), 18, "#DEDEDE", anchor="end"),
        *recording_badge(),
    ]
    for x in (114, 204):
        result.append(circle(window_x(x), window_y(26), 10.5,
                             fill="#2C2C2C", stroke="#1A1A1A", strokeWidth=0.55))
    sidebar_x, mode_x, icon_y = window_x(114), window_x(204), window_y(26)
    result.extend([
        rect(sidebar_x - 5, icon_y - 4, 10, 8, r=1, stroke="#717171", strokeWidth=0.7),
        line(sidebar_x - 1.4, icon_y - 4, sidebar_x - 1.4, icon_y + 4, "#717171", 0.7),
        rect(mode_x - 3, icon_y - 5, 6, 10, r=1, stroke="#717171", strokeWidth=0.7),
        line(mode_x - 2, icon_y - 2.1, mode_x + 2, icon_y - 2.1, "#717171", 0.7),
    ])
    for x in (-1.5, 0, 1.5):
        for y in (0, 2, 3.8):
            result.append(circle(mode_x + x, icon_y + y, 0.42, fill="#717171"))

    rows = (
        ("delete", "AC", "%", "÷"),
        ("7", "8", "9", "×"),
        ("4", "5", "6", "−"),
        ("1", "2", "3", "+"),
        ("negate", "0", ".", "="),
    )
    for row, keys in enumerate(rows):
        for column, key in enumerate(keys):
            # AX key frames start at (10, 133), span 48 points and step by 54.
            x, y = window_x(34 + column * 54), window_y(157 + row * 54)
            result.append(circle(x, y, round(24 * SCALE, 2), fill=KEY_FILL,
                                 stroke="#171717", strokeWidth=0.45))
            if key == "delete":
                result.append(path(
                    f"M{x - 6} {y} l4 -4.5 h6 q1 0 1 1 v7 q0 1 -1 1 h-6 z "
                    f"M{x - 0.5} {y - 2} l4 4 m0 -4 l-4 4",
                    stroke=KEY_TEXT, strokeWidth=0.85, linecap="round", linejoin="round",
                ))
            elif key == "negate":
                result.append(path(
                    f"M{x - 5.4} {y - 2.7} h3.5 m-1.75 -1.75 v3.5 "
                    f"M{x - 3.2} {y + 4.9} l6.4 -9.8 M{x + 1.8} {y + 3} h3.5",
                    stroke=KEY_TEXT, strokeWidth=0.9, linecap="round",
                ))
            else:
                result.append(text(key, x, y + 4.4, 12.2, KEY_TEXT, anchor="middle"))
    return result


def cursor():
    # Trace of KimiCU's cursor.png, with the white edge and blue body.
    # The tip touches the lower-right edge of the actual equals glyph.
    x, y = window_x(201), window_y(376)
    return [
        circle(x, y, 17, fill="url(#cursorHalo)"),
        path(
            f"M{x} {y + 1} c0 -2 2 -3 3.6 -1.9 l12.1 8.1 "
            "c1.6 1.1 1.3 3.1 -0.7 3.5 l-4.7 0.9 q-1.1 0.2 -1.9 1.1 "
            "l-3.2 3.9 c-1.4 1.6 -3.5 0.8 -3.7 -1.2 z",
            fill="url(#cursorFill)", stroke="#FFFFFF", strokeWidth=1.6,
            linejoin="round",
        ),
    ]


def scene(zh):
    prompt, reply = (
        ("请用计算器算出 128 × 24。", "计算结果是 3,072。")
        if zh else
        ("Calculate 128 × 24 in Calculator.", "The result is 3,072.")
    )
    return {
        "source": SOURCE,
        "width": 640,
        "height": 300,
        "background": "url(#desktopBackground)",
        "defs": [
            '<linearGradient id="desktopBackground" x2="1" y2="1">'
            '<stop stop-color="#F8FAFF"/><stop offset="1" stop-color="#DAE6FA"/></linearGradient>',
            '<linearGradient id="recordingFill" x2="0" y2="1">'
            '<stop stop-color="#7471E8"/><stop offset="1" stop-color="#6968E9"/></linearGradient>',
            '<linearGradient id="cursorFill" x2="0" y2="1">'
            '<stop stop-color="#6EB3FF"/><stop offset="1" stop-color="#338FF6"/></linearGradient>',
            '<radialGradient id="cursorHalo"><stop stop-color="#56A4FF" stop-opacity=".42"/>'
            '<stop offset="1" stop-color="#56A4FF" stop-opacity="0"/></radialGradient>',
        ],
        "elements": [
            rect(48, 96, 300, 47, r=11, fill="#FFFFFF", stroke="#CCD9EF"),
            path("M65 111 h12 q2 0 2 2 v9 q0 2 -2 2 h-5 l-4 3 v-3 h-3 q-2 0 -2 -2 v-9 q0 -2 2 -2 z",
                 stroke="#426BAA", strokeWidth=1.3, linejoin="round"),
            text(prompt, 90, 125, 14, "#233F6B", weight=500),
            text(reply, 48, 190, 21, "#172C52", weight=500),
            *calculator(),
            *cursor(),
        ],
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zh", action="store_true")
    print(json.dumps(scene(parser.parse_args().zh), ensure_ascii=False))
