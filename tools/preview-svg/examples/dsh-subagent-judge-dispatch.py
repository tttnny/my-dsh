#!/usr/bin/env python3
"""用一条任务示例说明试判和派工日志各能查到什么。"""

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ui import circle, rect, text


COPY = {
    'zh': {
        'feature': '子代理指派',
        'title': '按任务为子代理选模型',
        'summary': '用样例验证规则，在日志里查真实派工结果。',
        'sample': '试判样例任务',
        'task': '审查金额舍入逻辑',
        'match': '匹配类型 2',
        'validated': 'DSH 可以使用选中的模型',
        'log': '日志',
        'applied': '已应用规则',
        'kept': '保留原模型',
        'timeout': '判断超时',
        'duration': '189 毫秒',
    },
    'en': {
        'feature': 'Subagent dispatch',
        'title': 'Choose subagent models by task',
        'summary': 'Test a sample. Review real delegations in the log.',
        'sample': 'Try a sample task',
        'task': 'Review currency rounding',
        'match': 'Matched type 2',
        'validated': 'DSH can use the selected model',
        'log': 'Log',
        'applied': 'Rule applied',
        'kept': 'Kept original model',
        'timeout': 'Judgement timed out',
        'duration': '189 ms',
    },
}


def build_scene(zh):
    copy = COPY['zh' if zh else 'en']
    ink = '#202A45'
    muted = '#47546D'
    accent = '#3F52B8'
    border = '#D9E0EF'
    highlight = '#E9EEFF'
    neutral = '#F1F3F8'
    success = '#24694E'
    elements = [
        rect(0, 0, 640, 300, r=14, fill='#F1F3FA'),
        rect(32, 28, 4, 12, r=2, fill='#6275DE'),
        text(copy['feature'], 44, 39, 12, accent, 700),
        text(copy['title'], 32, 78, 27, ink, 700),
        text(copy['summary'], 32, 103, 14, muted),

        rect(32, 122, 280, 146, r=12, fill='#FFFFFF', stroke=border),
        text(copy['sample'], 50, 150, 16, ink, 700),
        rect(50, 162, 244, 31, r=7, fill=neutral),
        text(copy['task'], 62, 183, 14, ink),
        text(copy['match'], 50, 214, 12, accent, 700),
        text('deepseek-v4-pro · high', 50, 235, 14, ink, 700),
        circle(54, 252, 3, fill=success),
        text(copy['validated'], 64, 256, 13, success),

        rect(328, 122, 280, 146, r=12, fill='#FFFFFF', stroke=border),
        text(copy['log'], 346, 150, 16, ink, 700),
        rect(346, 162, 244, 41, r=7, fill=highlight),
        text(copy['applied'], 358, 179, 13, accent, 700),
        text(copy['match'], 358, 195, 13, muted),
        text(copy['duration'], 578, 195, 13, muted, anchor='end'),
        rect(346, 211, 244, 41, r=7, fill=neutral),
        text(copy['kept'], 358, 228, 13, ink, 700),
        text(copy['timeout'], 358, 244, 13, muted),
    ]
    return {
        'source': 'tools/preview-svg/examples/dsh-subagent-judge-dispatch.py',
        'width': 640,
        'height': 300,
        'background': 'none',
        'elements': elements,
    }


if __name__ == "__main__":
    print(json.dumps(build_scene("--zh" in sys.argv), ensure_ascii=False))
