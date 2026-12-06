#!/usr/bin/env python3
"""展示一条子代理任务如何根据规则选择模型。"""

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ui import circle, line, path, rect, text


COPY = {
    'zh': (
        '子代理任务', '审查金额舍入',
        '判断服务', '匹配规则',
        '应用规则', '高推理等级',
        '沿用原模型', '无有效匹配',
    ),
    'en': (
        'Subagent task', 'Review rounding',
        'Judge', 'Check rules',
        'Apply rule', 'High effort',
        'Keep model', 'No valid match',
    ),
}


def build_scene(language):
    task, sample, judge, match, applied, effort, kept, fallback = COPY[language]
    ink = '#1F2937'
    muted = '#4A5C73'
    blue = '#247BBF'
    blue_ink = '#184E86'
    neutral = '#7B8B9F'
    border = '#B7C3D2'
    elements = [
        rect(0.5, 0.5, 639, 299, r=20, fill='#F3F5F9', stroke='#E0E5ED'),

        line(200, 150, 220, 150, neutral, 2),
        line(367, 150, 389, 150, neutral, 2),
        path('M389 150 V106 Q389 94 401 94 H415', blue, 2.5),
        path('M389 150 V194 Q389 206 401 206 H415', neutral, 2),
        path('M214 145 L220 150 L214 155', neutral, 2, linecap='round', linejoin='round'),
        path('M409 89 L415 94 L409 99', blue, 2.5, linecap='round', linejoin='round'),
        path('M409 201 L415 206 L409 211', neutral, 2, linecap='round', linejoin='round'),
        circle(389, 150, 3, fill=neutral),

        rect(32, 105, 168, 90, r=14, fill='#FFFFFF', stroke=border, strokeWidth=1.5),
        text(task, 48, 141, 19, ink, 700),
        text(sample, 48, 168, 17, muted),

        rect(228, 105, 139, 90, r=14, fill='#FFFFFF', stroke=border, strokeWidth=1.5),
        text(judge, 244, 141, 19, ink, 700),
        text(match, 244, 168, 17, muted),

        rect(423, 38, 185, 112, r=14, fill='#E4EDF8', stroke='#8EB3DC', strokeWidth=1.5),
        text(applied, 439, 69, 17, blue_ink, 700),
        text('deepseek-v4-pro', 439, 100, 19, ink, 700),
        text(effort, 439, 126, 17, muted),

        rect(423, 167, 185, 78, r=14, fill='#FFFFFF', stroke=border, strokeWidth=1.5),
        text(kept, 439, 198, 19, ink, 700),
        text(fallback, 439, 224, 17, muted),
    ]
    return {
        'source': 'tools/preview-svg/examples/dsh-subagent-judge-dispatch.py',
        'width': 640,
        'height': 300,
        'background': 'none',
        'elements': elements,
    }


if __name__ == '__main__':
    print(json.dumps(build_scene('zh' if '--zh' in sys.argv else 'en'), ensure_ascii=False))
