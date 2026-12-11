#!/usr/bin/env python3
"""Preview and copy a rewritten prompt with the original draft intact."""
import json
from pathlib import Path
import sys

from fontTools.svgLib.path import parse_path
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ui import circle, path, rect, text

INK = '#0F1115'
SECONDARY = '#61666B'
MUTED = '#81858C'
LINE = '#E4E7EC'
SURFACE = '#F7F8FA'
ACCENT = '#4F46E5'

STAR = (
    'M12 2 20.66 17 3.34 17Z M12 22 3.34 7 20.66 7Z'
)


def glyph(d, cx, cy, size, color, view_box=24, stroke=False, stroke_width=1.7):
    factor = size / view_box
    pen = SVGPathPen(None, ntos=lambda value: f'{value:.3f}')
    parse_path(d, TransformPen(pen, (factor, 0, 0, factor, cx - size / 2, cy - size / 2)))
    if stroke:
        return path(pen.getCommands(), stroke=color, strokeWidth=stroke_width, linecap='round', linejoin='round')
    return path(pen.getCommands(), fill=color)


def plus_button(cx, cy):
    return [
        circle(cx, cy, 13, fill='#F3F4F6'),
        path(f'M{cx - 4.5} {cy} H{cx + 4.5}', stroke=SECONDARY, strokeWidth=1.6, linecap='round'),
        path(f'M{cx} {cy - 4.5} V{cy + 4.5}', stroke=SECONDARY, strokeWidth=1.6, linecap='round'),
    ]


def shield(x, y):
    return path(
        f'M{x + 6} {y + 1} L{x + 1} {y + 2.8} V{y + 5.4} '
        f'C{x + 1} {y + 8.2} {x + 3.2} {y + 10.2} {x + 6} {y + 11.2} '
        f'C{x + 8.8} {y + 10.2} {x + 11} {y + 8.2} {x + 11} {y + 5.4} '
        f'V{y + 2.8} Z',
        stroke=MUTED, strokeWidth=1.2, linejoin='round',
    )


def chevron_down(x, y):
    return path(f'M{x} {y} l3.2 3.2 l3.2 -3.2', stroke=MUTED, strokeWidth=1.3, linecap='round', linejoin='round')


def send_button(cx, cy):
    return [
        circle(cx, cy, 13, fill='#A8C7FA'),
        path(f'M{cx} {cy + 4.5} V{cy - 4.5}', stroke='#FFFFFF', strokeWidth=1.8, linecap='round'),
        path(f'M{cx - 3.6} {cy - 1} L{cx} {cy - 4.8} L{cx + 3.6} {cy - 1}', stroke='#FFFFFF',
             strokeWidth=1.8, linecap='round', linejoin='round'),
    ]


def toolbar(y, chinese):
    access = '完全权限' if chinese else 'Full access'
    access_width = 48 if chinese else 61
    elements = []
    elements += plus_button(74, y)
    elements.append(shield(98, y - 5.5))
    elements.append(text(access, 114, y + 4, 12, SECONDARY))
    elements.append(chevron_down(114 + access_width + 5, y + 0.5))
    elements.append(glyph(STAR, 311, y, 16, ACCENT, stroke=True))
    elements.append(text('DeepSeek-V4.1-Flash · DeepSeek Max', 329, y + 4, 12, SECONDARY))
    elements += send_button(568, y)
    return elements


def scene(chinese):
    title, close, copy, draft, first, second = (
        ('增强结果', '关闭', '复制增强结果', '帮我改一下登录页',
         '请优化登录页的布局与视觉层级，统一间距，突出主操作按钮，',
         '并为移动端补充自适应样式。') if chinese else
        ('Enhanced prompt', 'Close', 'Copy enhanced prompt', 'Improve the login page',
         'Refine the login page layout and hierarchy. Align spacing,',
         'emphasize the primary action, and adapt it for mobile.')
    )
    width = 104 if chinese else 166
    elements = [
        rect(48, 180, 544, 90, r=20, fill='#FFFFFF', stroke=LINE),
        text(draft, 72, 214, 15, INK),
        *toolbar(244, chinese),
        rect(72, 30, 496, 140, r=16, fill='#FFFFFF', stroke=LINE,
             shadow={'dy': 4, 'blur': 10, 'color': '#0F172A', 'opacity': 0.06}),
        text(title, 94, 60, 15, INK, 500),
        text(first, 94, 88, 14, INK),
        text(second, 94, 110, 14, INK),
        text(close, 526 - width, 146, 13, SECONDARY, anchor='end'),
        rect(548 - width, 126, width, 30, r=9, fill=INK),
        text(copy, 548 - width / 2, 146, 13, '#FFFFFF', anchor='middle'),
    ]
    return {
        'source': 'tools/preview-svg/examples/dsh-enhance-prompt.py',
        'width': 640,
        'height': 300,
        'background': SURFACE,
        'elements': elements,
    }


if __name__ == '__main__':
    print(json.dumps(scene('--zh' in sys.argv), ensure_ascii=False))
