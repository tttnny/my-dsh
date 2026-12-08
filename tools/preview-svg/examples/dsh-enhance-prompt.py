#!/usr/bin/env python3
"""A short composer draft is rewritten into a fuller prompt by the star button."""
import json
from pathlib import Path
import sys

from fontTools.svgLib.path import parse_path
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ui import circle, line, path, rect, text

INK = '#0F1115'
SECONDARY = '#61666B'
MUTED = '#81858C'
LINE = '#E4E7EC'
SURFACE = '#F7F8FA'
ACCENT = '#4F46E5'
BADGE_LINE = '#E0E7FF'

STAR = (
    'M12 2 20.66 17 3.34 17Z M12 22 3.34 7 20.66 7Z'
)
RESTORE = 'M20 12a8 8 0 1 1-2.4-5.7M20 4v5h-5'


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


def toolbar(y, chinese, restore):
    access = '完全权限' if chinese else 'Full access'
    access_width = 48 if chinese else 61
    elements = []
    elements += plus_button(74, y)
    elements.append(shield(98, y - 5.5))
    elements.append(text(access, 114, y + 4, 12, SECONDARY))
    elements.append(chevron_down(114 + access_width + 5, y + 0.5))
    if restore:
        elements.append(glyph(RESTORE, 311, y, 17, INK, view_box=24, stroke=True, stroke_width=2.4))
    else:
        elements.append(glyph(STAR, 311, y, 15, SECONDARY, stroke=True))
    elements.append(text('DeepSeek-V4.1-Flash · DeepSeek Max', 329, y + 4, 12, SECONDARY))
    elements += send_button(568, y)
    return elements


def card(y, chinese, enhanced):
    elements = [
        rect(48, y, 544, 98, r=20, fill='#FFFFFF', stroke=LINE, strokeWidth=1,
             shadow={'dy': 4, 'blur': 10, 'color': '#0F172A', 'opacity': 0.06}),
    ]
    if enhanced:
        if chinese:
            lines = ['请优化登录页的布局与视觉层级：统一间距，突出主操作按钮，', '并为移动端补充自适应样式。']
        else:
            lines = [
                'Refine the login page layout and hierarchy: align spacing,',
                'emphasize the primary action, and adapt it for mobile.',
            ]
        for index, value in enumerate(lines):
            elements.append(text(value, 72, y + 32 + index * 20, 13, INK))
    else:
        elements.append(text('帮我改一下登录页' if chinese else 'Improve the login page', 72, y + 38, 14, INK))
    elements += toolbar(y + 72, chinese, enhanced)
    return elements


def scene(chinese):
    elements = []
    elements += card(28, chinese, False)
    elements.append(line(320, 131, 320, 175, '#CBD5E1', width=1.4))
    elements.append(path('M314 169 L320 176 L326 169', stroke='#CBD5E1', strokeWidth=1.4,
                         linecap='round', linejoin='round'))
    elements += card(180, chinese, True)
    elements.append(circle(320, 153, 15, fill='#FFFFFF', stroke=BADGE_LINE, strokeWidth=1.5))
    elements.append(glyph(STAR, 320, 153, 20, ACCENT, stroke=True))
    return {
        'source': 'tools/preview-svg/examples/dsh-enhance-prompt.py',
        'width': 640,
        'height': 300,
        'background': SURFACE,
        'elements': elements,
    }


if __name__ == '__main__':
    print(json.dumps(scene('--zh' in sys.argv), ensure_ascii=False))
