#!/usr/bin/env python3
"""An assistant reply showing Native Plus headings, quotations, and tables."""
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ui import line, path, rect, text

INK = '#0F1115'
HEADING = '#1E40AF'
BLUE = '#4176E6'


def scene(chinese):
    if chinese:
        heading = '阳台香草养护'
        body = '罗勒和薄荷的土壤干得快慢不同，早上分别检查两盆。'
        quote = '等表土摸起来干燥时，再从根部浇水。'
        rows = [('香草', '适合摆放的位置'), ('罗勒', '阳光充足的栏杆旁'), ('薄荷', '避风的角落')]
        second_column = 331.813
    else:
        heading = 'Balcony herb care'
        body = 'Basil and mint dry out at different rates. Check each pot in the morning.'
        quote = 'Water at the base when the top layer of soil feels dry.'
        rows = [('Herb', 'Where to place it'), ('Basil', 'Sunny railing'), ('Mint', 'Sheltered corner')]
        second_column = 328.766

    # Measured from host MarkdownText with the plugin's styles and default
    # 1.75 line-height and 10px paragraph gap, in a 544px reply column.
    elements = [
        text(heading, 48, 43, 22.4, HEADING, weight=700, condense=1 if chinese else .95),
        text(body, 48, 78.125, 14, INK),
        rect(48, 99.625, 544, 40.5, r=8, fill='#F4F7FE'),
        rect(55, 107.625, 3, 24.5, r=1.5, fill=BLUE),
        text(quote, 66, 124.625, 14, INK),
        path('M48 162.125Q48 154.125 56 154.125H584Q592 154.125 592 162.125V197.125H48Z',
             fill='#ECF1FD'),
        line(48, 196.5, 592, 196.5, '#CFD3DE'),
        line(48, 239.5, 592, 239.5, '#E5E5E5'),
        path('M49 279Q50 282.5 56 282.5H584Q590 282.5 591 279', stroke='#E5E5E5'),
    ]
    for index, (herb, placement) in enumerate(rows):
        baseline = 180.125 + index * 43
        weight = 700 if index == 0 else 400
        elements.extend((
            text(herb, 60, baseline, 13, INK, weight=weight),
            text(placement, second_column, baseline, 13, INK, weight=weight),
        ))
    return {
        'source': 'tools/preview-svg/examples/dsh-native-plus.py',
        'width': 640,
        'height': 300,
        'background': '#FFFFFF',
        'elements': elements,
    }


if __name__ == '__main__':
    print(json.dumps(scene('--zh' in sys.argv), ensure_ascii=False))
