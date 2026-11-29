#!/usr/bin/env python3
"""The cross-provider picker with a saved favorite and a different active model."""
import json
from pathlib import Path
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.svgLib.path import parse_path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ui import line, path, rect, text

INK = '#0F1115'
SECONDARY = '#61666B'
MUTED = '#81858C'
LINE = '#E6E6E6'
BLUE = '#4176E6'

ARTWORK = {
    # The regular close, search, and check shapes from the host icon sprite.
    'close': 'M2.5 2.5L13.5 13.5M13.5 2.5L2.5 13.5',
    'search': (
        'M6.58727 11.8586C9.55061 11.8586 11.9529 9.45637 11.9529 6.49304'
        'C11.9529 3.5297 9.55061 1.12744 6.58727 1.12744'
        'C3.62394 1.12744 1.22168 3.5297 1.22168 6.49304'
        'C1.22168 9.45637 3.62394 11.8586 6.58727 11.8586Z'
        'M10.2991 10.3933L14.7783 14.8725'
    ),
    'check': 'M2.25 8.5L5.49732 11.7473C5.90519 12.1552 6.57263 12.1344 6.95426 11.7018L13.75 4',
    # The plugin's filled StarIcon, on its own 24-unit viewBox.
    'star': 'M12 3.2l2.7 5.6 6.1.85-4.45 4.3 1.08 6.05L12 17.1l-5.43 2.9 1.08-6.05L3.2 9.65l6.1-.85z',
}


def glyph(name, x, y, size, color):
    size_in_viewbox = 24 if name == 'star' else 16
    factor = size / size_in_viewbox
    pen = SVGPathPen(None, ntos=lambda value: f'{value:.3f}')
    parse_path(ARTWORK[name], TransformPen(pen, (factor, 0, 0, factor, x, y)))
    if name == 'star':
        return path(pen.getCommands(), fill=color)
    return path(pen.getCommands(), stroke=color, linecap='round', linejoin='round')


def scene(chinese):
    title, search, all_label, close, effort, images = (
        ('切换模型', '搜索模型或提供商…', '全部', '关闭', '思考', '图片输入') if chinese
        else ('Switch model', 'Search models or providers…', 'All', 'close', 'Effort', 'Images')
    )
    all_width = 46 if chinese else 36.625
    # Chrome measurements of ModelPicker and the host Modal/Input. The 704×330
    # frame crops the blank area outside the dialog from a 704×379 viewport.
    elements = [
        rect(24, 13.406, 656, 303.188, r=22, fill='#FFFFFF', stroke='#AFAFAF', strokeWidth=.5,
             shadow={'dy': 3, 'blur': 6, 'color': '#000000', 'opacity': .11}),
        text(title, 48, 55.406, 16, INK, weight=500),
        glyph('close', 635, 42.406, 14, SECONDARY),
        rect(68.5, 83.906, 585, 33, r=11.5, fill='#FFFFFF', stroke=BLUE),
        glyph('search', 78, 93.406, 14, MUTED),
        text(search, 101, 105.406, 14, MUTED),
        rect(64, 129.406, all_width, 30, r=8, fill='#F2F3F4'),
        text(all_label, 74, 148.406, 13, INK, weight=600),
        text('DeepSeek', 76 + all_width, 148.406, 13, SECONDARY),
        text('Kimi', 158.719 + all_width, 148.406, 13, SECONDARY),
        line(48, 159.906, 656, 159.906, LINE),
        text('Kimi K2.5', 67, 185.406, 11.5, INK),
        text(f'Kimi · 256k ctx · {effort} · {images}', 67, 203.406, 12, MUTED),
        glyph('star', 607, 183.906, 14, '#F59E0B'),
        text('DeepSeek V4 Pro', 67, 230.406, 11.5, INK),
        text(f'DeepSeek · 1M ctx · {effort}', 67, 248.406, 12, MUTED),
        glyph('check', 628, 227.906, 16, INK),
        line(48, 278.094, 656, 278.094, LINE),
        text('Esc', 68, 301.594, 12, MUTED),
        text(close, 94.156, 301.594, 12, MUTED),
    ]
    return {
        'source': 'tools/preview-svg/examples/dsh-model-submenu.py',
        'width': 704,
        'height': 330,
        'canvas': [640, 300],
        'background': '#C2C2C2',
        'elements': elements,
    }


if __name__ == '__main__':
    print(json.dumps(scene('--zh' in sys.argv), ensure_ascii=False))
