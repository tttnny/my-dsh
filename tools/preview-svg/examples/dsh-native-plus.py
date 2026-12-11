from ui import BLUE, INK, RULE, SECONDARY, circle, line, rect, text, text_width


def scene(zh):
    title = "发布检查" if zh else "Release review"
    tabs = ("对话", "轨迹", "统计") if zh else ("Chat", "Trajectory", "Statistics")
    more = round(60 + text_width(title, 18, 500) + 20, 2)
    items = [
        text(title, 60, 68, 18, INK, 500),
        *(circle(more + dx, 62, 1.8, SECONDARY) for dx in (-6, 0, 6)),
        line(32, 91, 608, 91, RULE),
        text("回归测试" if zh else "Regression tests", 72, 140, 24, BLUE, 700),
        rect(72, 160, 496, 84, 12, "#F4F4F4"),
        rect(80, 169, 3, 66, 1.5, BLUE),
        text("所有用例均已通过。" if zh else "All tests passed.", 100, 193, 18, INK),
        text("下一步检查移动端布局。" if zh else "Next, check the mobile layout.", 100, 222, 18, INK),
    ]
    x = 574
    for tab in reversed(tabs):
        selected = tab == tabs[0]
        width = round(text_width(tab, 16, 500), 2)
        items.append(text(tab, x, 68, 16, BLUE if selected else SECONDARY, 500, "end"))
        if selected:
            items.append(line(x - width, 90, x, 90, BLUE, 3, linecap="round"))
        x -= width + 28
    return items
