from ui import circle, icon, line, path, rect, text, text_width

PANEL_FILL = "#F9F8F7"
SIDEBAR_FILL = "#F4F3F1"
CARD_FILL = "#F4F2EE"
RULE = "#E6E4E0"
INK = "#262523"
SECONDARY = "#5D5B57"
BLUE = "#4176E6"
BUBBLE = "#E2ECFC"
CHARCOAL = "#242321"


def scene(zh):
    pin = "M16 3l5 5-3 1-3 4 .5 3.5-2 2-8-8 2-2L11 9l4-3zM9.5 14.5 4 20"
    question = "暖白与蓝黑配色" if zh else "Warm paper theme"
    response = "暖白纸面搭配官方蓝与炭黑。" if zh else "Warm paper with blue & charcoal."
    sans = 500 if zh else "sans"
    q_width = round(text_width(question, 15, sans) + 28, 2)
    tab_chat = "对话" if zh else "Chat"
    tab_stats = "统计" if zh else "Stats"
    tab_chat_w = round(text_width(tab_chat, 12, sans), 2)
    items = [
        rect(33, 23, 152, 254, 19, SIDEBAR_FILL),
        rect(152, 23, 33, 254, fill=SIDEBAR_FILL),
        line(185, 23, 185, 277, RULE),
        text("工作区" if zh else "Workspaces", 52, 62, 13, SECONDARY, 500),
        icon(pin, 150, 47, 19, SECONDARY, box=24, stroke=1.8),
        path("M52 93h6l2.5 2.5h8.5v10H52z", BLUE, 1.5, linejoin="round"),
        text("my-dsh", 78, 105, 14, INK, 500),
        circle(164, 100, 3.5, BLUE),
        path("M52 131h6l2.5 2.5h8.5v10H52z", SECONDARY, 1.5, linejoin="round"),
        text("docs", 78, 143, 14, SECONDARY),
        rect(50, 224, 114, 30, 8, CHARCOAL),
        text("新会话" if zh else "New session", 107, 244, 13, "#FEFEFD", 500, anchor="middle"),
        line(185, 62, 607, 62, RULE),
        text("界面与主题" if zh else "Interface & Theme", 205, 48, 13, INK, 500),
        text(tab_chat, 526, 48, 12, BLUE, 500, anchor="end"),
        rect(526 - tab_chat_w, 59, tab_chat_w, 2.5, 1.2, BLUE),
        text(tab_stats, 578, 48, 12, SECONDARY, anchor="end"),
        rect(584 - q_width, 78, q_width, 38, 14, BUBBLE),
        text(question, 570, 102, 15, INK, sans, anchor="end"),
        text(response, 206, 150, 17, INK, "cjk-serif" if zh else "serif"),
        rect(206, 172, 378, 82, 12, CARD_FILL, RULE),
        rect(214, 182, 3, 62, 1.5, BLUE),
        text("body", 230, 208, 15, "#BE2D62", "mono"),
        text("{", 276, 208, 15, INK, "mono"),
        text("background:", 292, 208, 15, "#3263D1", "mono"),
        text("#F9F8F7;", 402, 208, 15, "#257A3A", "mono"),
        text("}", 482, 208, 15, INK, "mono"),
        text("--accent: #4176E6; --primary: #242321;", 230, 236, 13, SECONDARY, "mono"),
    ]
    return items
