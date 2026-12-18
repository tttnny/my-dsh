from ui import rect, text, text_width

PANEL_FILL = "#F9F8F7"
INK = "#262523"


def scene(zh):
    question = "怎样把网页背景改成暖白？" if zh else "How do I give my page a warm white background?"
    response = "在样式表里加上这条规则。" if zh else "Add this rule to your stylesheet."
    sans = 500 if zh else "sans"
    width = round(text_width(question, 18, sans) + 36, 2)
    return [
        rect(568 - width, 50, width, 48, 16, "#E2ECFC"),
        text(question, 550, 81, 18, INK, sans, anchor="end"),
        text(response, 72, 151, 23, INK, "cjk-serif" if zh else "serif"),
        rect(72, 175, 496, 70, 12, "#F4F3F0"),
        text("body", 94, 217, 20, "#A24538", "mono"),
        text("{", 154, 217, 20, INK, "mono"),
        text("background:", 178, 217, 20, "#375DA4", "mono"),
        text("#F9F8F7", 322, 217, 20, "#16715C", "mono"),
        text("; }", 406, 217, 20, INK, "mono"),
    ]
