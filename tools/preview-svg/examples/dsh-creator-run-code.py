from ui import BLUE, FILL, INK, MUTED, SECONDARY, bubble, circle, path, rect, text, text_width


def scene(zh):
    name = "模块检查" if zh else "Module checks"
    status = "运行中" if zh else "Running"
    separator = round(110 + text_width(name, 17, 500) + 12, 2)
    dot = round(552 - text_width(status, 15, 500) - 12, 2)
    return [
        *bubble("并行检查三个模块" if zh else "Check three modules in parallel"),
        path("M81 135l-7 7 7 7m14-14 7 7-7 7m-5-16-5 18", MUTED, 1.8, linecap="round"),
        text("正在运行代码" if zh else "Running code", 115, 148, 17, MUTED),
        rect(72, 180, 496, 46, 11, FILL),
        path("M89 197l6 6-6 6", MUTED, 1.8, linecap="round", linejoin="round"),
        text(name, 110, 209, 17, INK, 500),
        circle(separator, 203, 1.8, MUTED),
        text("3 个成员" if zh else "3 members", separator + 12, 209, 17, SECONDARY),
        circle(dot, 203, 4, BLUE),
        text(status, 552, 208, 15, SECONDARY, 500, "end"),
    ]
