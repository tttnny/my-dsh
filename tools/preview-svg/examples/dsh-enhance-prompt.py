from ui import BLUE, FILL, INK, MUTED, RULE, SECONDARY, WHITE, circle, icon, path, rect, text, text_width

STAR = "M12 2 20.66 17 3.34 17Z M12 22 3.34 7 20.66 7Z"


def plus_button(cx, cy):
    return [
        circle(cx, cy, 13, fill='#F3F4F6'),
        path(f'M{cx - 4.5} {cy} H{cx + 4.5}', stroke=SECONDARY, strokeWidth=1.6, linecap='round'),
        path(f'M{cx} {cy - 4.5} V{cy + 4.5}', stroke=SECONDARY, strokeWidth=1.6, linecap='round'),
    ]


def shield(x, y):
    return path(
        f'M{x + 6} {y + 1} L{x + 1} {y + 2.8} V{y + 5.4} '
        f'C{x + 1} {y + 8.2} {x + 3.2} {y + 10.2} {x + 6} {y + 11.2} '
        f'C{x + 8.8} {y + 10.2} {x + 11} {y + 8.2} {x + 11} {y + 5.4} '
        f'V{y + 2.8} Z',
        stroke=MUTED, strokeWidth=1.2, linejoin='round',
    )


def chevron_down(x, y):
    return path(f'M{x} {y} l3.2 3.2 l3.2 -3.2', stroke=MUTED, strokeWidth=1.3, linecap='round', linejoin='round')


def send_button(cx, cy):
    return [
        circle(cx, cy, 13, fill='#4176E6'),
        path(f'M{cx} {cy + 4.5} V{cy - 4.5}', stroke='#FFFFFF', strokeWidth=1.8, linecap='round'),
        path(f'M{cx - 3.6} {cy - 1} L{cx} {cy - 4.8} L{cx + 3.6} {cy - 1}', stroke='#FFFFFF',
             strokeWidth=1.8, linecap='round', linejoin='round'),
    ]


def scene(zh):
    access = "完全权限" if zh else "Full access"
    close = "关闭" if zh else "Close"
    copy = "复制增强结果" if zh else "Copy enhanced prompt"
    copy_width = round(text_width(copy, 14) + 24, 2)
    copy_x = 500 - copy_width
    close_width = round(text_width(close, 14) + 24, 2)
    close_x = copy_x - 8 - close_width
    return [
        rect(54, 181, 532, 85, 18, WHITE, RULE),
        text("帮我改一下登录页" if zh else "Improve the login page", 74, 211, 17, INK),
        *plus_button(82, 241),
        shield(107, 235),
        text(access, 125, 246, 14, SECONDARY),
        chevron_down(round(131 + text_width(access, 14), 2), 240),
        icon(STAR, 342, 230, 22, BLUE, box=24, stroke=1.8),
        text("DeepSeek V4 Pro", 376, 246, 14, SECONDARY),
        *send_button(556, 241),
        rect(125, 32, 390, 141, 13, WHITE, RULE, shadow={"dy": 3, "blur": 6}),
        text("增强结果" if zh else "Enhanced prompt", 140, 57, 16, INK, 500),
        text("请优化登录页布局，突出登录按钮，" if zh else "Refine the login layout. Make the sign-in",
             140, 85, 16, INK),
        text("并确保在手机上也能轻松操作。" if zh else "button easy to find and tap on mobile.",
             140, 108, 16, INK),
        rect(close_x, 126, close_width, 32, 8, WHITE, RULE),
        text(close, close_x + 12, 147, 14, INK),
        rect(copy_x, 126, copy_width, 32, 8, FILL),
        text(copy, copy_x + 12, 147, 14, BLUE),
    ]
