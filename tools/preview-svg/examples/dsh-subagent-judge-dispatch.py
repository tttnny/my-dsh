from ui import BLUE, FILL, INK, MUTED, RULE, SECONDARY, circle, path, rect, text


def scene(zh):
    return [
        rect(56, 63, 206, 174, 15, FILL),
        text("子代理任务" if zh else "Subagent task", 76, 96, 16, SECONDARY, 500),
        text("审查金额舍入" if zh else "Review rounding", 76, 128, 19, INK, 700),
        path("M76 150H242", RULE),
        text("判断服务" if zh else "Judge", 76, 181, 16, SECONDARY),
        text("匹配规则" if zh else "Check rules", 76, 211, 18, INK, 500),
        path("M262 150H302V105Q302 94 313 94H345", BLUE, 2),
        path("M302 150V201Q302 212 313 212H345", MUTED, 2),
        path("M338 88l7 6-7 6", BLUE, 2, linecap="round", linejoin="round"),
        path("M338 206l7 6-7 6", MUTED, 2, linecap="round", linejoin="round"),
        circle(302, 150, 4, BLUE),
        rect(356, 42, 228, 106, 15, "#EDF3FF", "#BDCEEF"),
        text("命中规则" if zh else "Rule matched", 374, 71, 16, BLUE, 500),
        text("deepseek-v4-pro", 374, 102, 20, INK, 700),
        text("高推理等级" if zh else "High effort", 374, 130, 16, SECONDARY),
        rect(356, 170, 228, 84, 15, FILL),
        text("无有效匹配" if zh else "No valid match", 374, 201, 16, SECONDARY),
        text("沿用原模型" if zh else "Keep original model", 374, 232, 18, INK, 500),
    ]
