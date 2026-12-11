from ui import BLUE, CHECK, INK, MUTED, RULE, SECONDARY, WHITE, circle, icon, line, rect, text, text_width


def branch_icon(x, y):
    return [
        icon(
            "M1.01503 8.0001L5.6964 8.0001C6.41913 8.0001 6.78049 8.0001 7.12115 7.91951"
            "C7.4232 7.84804 7.71233 7.73014 7.97821 7.57C8.27809 7.38939 8.5364 7.13669 9.05303 6.63129L11.3281 4.40564"
            "M1.01221 7.9999L5.6964 7.9999C6.41913 7.9999 6.78049 7.9999 7.12115 8.08049"
            "C7.4232 8.15196 7.71233 8.26986 7.97821 8.43C8.27809 8.61061 8.5364 8.86331 9.05303 9.36871L11.3281 11.5944",
            x, y, 16, SECONDARY, stroke=1.2,
        ),
        circle(x + 12.4502, y + 3.3079, 1.56962, stroke=SECONDARY),
        circle(x + 12.4502, y + 12.6921, 1.56962, stroke=SECONDARY),
    ]


def import_icon(x, y):
    return [icon(
        "M8 1.95317V10.0469M4.25 6.29688L8 10.0469L11.75 6.29688"
        "M1.5 10.0469V13.158C1.5 13.3937 1.60536 13.6198 1.79289 13.7865"
        "C1.98043 13.9532 2.23478 14.0469 2.5 14.0469H13.5"
        "C13.7652 14.0469 14.0196 13.9532 14.2071 13.7865C14.3946 13.6198 14.5 13.3937 14.5 13.158V10.0469",
        x, y, 16, SECONDARY, stroke=1.2,
    )]


def button(label, right, symbol):
    width = round(text_width(label, 14) + 44, 2)
    x = right - width
    return x, [
        rect(x, 231, width, 32, 9, WHITE, RULE),
        *symbol(x + 11, 239),
        text(label, x + 32, 252, 14, INK),
    ]


def scene(zh):
    kind = "多选" if zh else "Multiple choice"
    option = "步道和等高线" if zh else "Trails and contour lines"
    badge = "推荐" if zh else "Recommended"
    badge_x = round(98 + text_width(option, 16), 2)
    question_x = round(94 + text_width(kind, 15), 2)
    left, submit = button("导入输入框" if zh else "Import to composer", 576, import_icon)
    _, branch = button("从这里分叉" if zh else "Branch from here", left - 8, branch_icon)
    return [
        text("已填 1 / 1 题" if zh else "1 / 1 answered", 64, 52, 14, MUTED),
        text("1.", 64, 83, 16, MUTED),
        text(kind, 86, 83, 15, MUTED),
        text("离线地图要预存哪些内容？" if zh else "What should the offline map include?",
             question_x, 83, 16, INK, 500),
        rect(64, 100, 18, 18, 5, INK),
        icon(CHECK, 66, 102, 14, WHITE, stroke=1.6),
        text(option, 90, 115, 16, INK),
        rect(badge_x, 98, round(text_width(badge, 13, 500) + 18, 2), 23, 11.5, "#ECF1FD"),
        text(badge, badge_x + 9, 114, 13, BLUE, 500),
        rect(64, 134, 18, 18, 5, WHITE, "#B8C0CC", 1.3),
        text("饮水点和避难所" if zh else "Water sources and shelters", 90, 149, 16, INK),
        rect(64, 167, 512, 51, 11, WHITE, "#C8CFD9"),
        text("也请保留比例尺。" if zh else "Include the scale bar, too.", 77, 194, 16, INK),
        line(563, 214, 572, 205, MUTED),
        line(568, 214, 572, 210, MUTED),
        *branch, *submit,
    ]
