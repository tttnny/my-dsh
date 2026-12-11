from ui import FILL, INK, bubble, rect, text


def scene(zh):
    sans = 500 if zh else "sans"
    serif = "cjk-serif" if zh else "serif"
    return [
        *bubble("怎么输出一句问候？" if zh else "How do I print a greeting?", sans),
        text("试试这行代码。" if zh else "Try this line of code.", 72, 154, 28, INK, serif),
        rect(72, 178, 496, 68, 13, FILL),
        text('print("Hello, world!")', 96, 219, 21, INK, "mono"),
    ]
