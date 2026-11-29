#!/usr/bin/env python3
"""样例任务由类型编号选出模型和推理等级，回显宿主校验结果。"""

import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from ui import path, rect, text


def build_scene(zh):
    ink = "#0F1115"
    muted = "#81858C"
    title, description, task, button, selected, validated = (
        ("试判样例任务", ("发送后，这段文字和已保存的类型清单会发给配置的判断服务。",
                        "使用已保存的设置，不会派出子代理或写入日志。"),
         "审查金额舍入逻辑，列出边界用例。", "发送样例并试判", "类型 2", "路线校验通过。")
        if zh else
        ("Try a sample task", ("Sending will transmit this text and the configured type list to the configured",
                              "judgement service. Uses saved settings; does not dispatch a subagent or write a log."),
         "Review the currency rounding logic and list edge cases.", "Send sample for judgement",
         "Type 2", "Route validation passed.")
    )
    x, width = 55, 530
    elements = [
        rect(36, 22, 568, 256, r=20, fill="#FFFFFF", stroke="#D6D6D7", strokeWidth=0.5),
        text(title, x, 54, 14, ink, 500),
        text(description[0], x, 86, 12, muted),
        text(description[1], x, 104, 12, muted),
        rect(x, 119, width, 37, r=2, fill="#FFFFFF", stroke="#767676"),
        text(task, x + 4, 135, 13.3, "#000000"),
        path("M577 154l6-6 M581 154l2-2", "#9B9B9B", 0.7),
        rect(x, 168, width, 28, r=8, fill="#FFFFFF", stroke="#D6D6D7", strokeWidth=0.5),
        text(button, x + width / 2, 186, 12, ink, anchor="middle"),
        text(selected, x, 220, 14, ink),
        text("deepseek · deepseek-v4-pro · max", x, 239, 14, ink),
        text(validated, x, 258, 14, ink),
    ]
    return {"source": "tools/preview-svg/examples/dsh-subagent-judge-dispatch.py", "width": 640,
            "height": 300, "background": "#F7F8FA", "elements": elements}


if __name__ == "__main__":
    print(json.dumps(build_scene("--zh" in sys.argv), ensure_ascii=False))
