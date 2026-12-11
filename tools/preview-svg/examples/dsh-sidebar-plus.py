from ui import INK, MUTED, RULE, SECONDARY, WHITE, circle, icon, line, path, rect, text


def scene(zh):
    pin = "M16 3l5 5-3 1-3 4 .5 3.5-2 2-8-8 2-2L11 9l4-3zM9.5 14.5 4 20"
    items = [
        rect(33, 23, 260, 254, 19, "#F8F9FB"),
        rect(260, 23, 33, 254, fill="#F8F9FB"),
        line(293, 23, 293, 277, RULE),
        text("工作区" if zh else "Workspaces", 64, 72, 16, SECONDARY, 500),
        icon(pin, 242, 53, 25, INK, box=24, stroke=1.8),
        circle(260, 116, 4, MUTED),
        text("整理发布说明" if zh else "Release notes", 320, 72, 19, INK, 500),
        rect(318, 178, 264, 72, 18, WHITE, RULE),
        circle(550, 218, 16, "#B7C0CD"),
        path("M550 225v-14m-6 6 6-6 6 6", WHITE, 2, linecap="round", linejoin="round"),
    ]
    for y, name in zip((116, 168, 220), ("my-dsh", "docs", "website")):
        items += [
            path(f"M65 {y-7}h7l3 3h10v12H65z", SECONDARY, 1.6, linejoin="round"),
            text(name, 100, y + 6, 18, INK),
        ]
    return items
