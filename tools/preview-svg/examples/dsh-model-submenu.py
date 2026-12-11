from ui import BLUE, CHECK, FILL, INK, MUTED, RULE, SECONDARY, icon, line, rect, text, text_width

ARTWORK = {
    'close': 'M2.5 2.5L13.5 13.5M13.5 2.5L2.5 13.5',
    'search': (
        'M6.58727 11.8586C9.55061 11.8586 11.9529 9.45637 11.9529 6.49304'
        'C11.9529 3.5297 9.55061 1.12744 6.58727 1.12744'
        'C3.62394 1.12744 1.22168 3.5297 1.22168 6.49304'
        'C1.22168 9.45637 3.62394 11.8586 6.58727 11.8586Z'
        'M10.2991 10.3933L14.7783 14.8725'
    ),
    'star': 'M12 3.2l2.7 5.6 6.1.85-4.45 4.3 1.08 6.05L12 17.1l-5.43 2.9 1.08-6.05L3.2 9.65l6.1-.85z',
}


def scene(zh):
    tabs = ("全部" if zh else "All", "DeepSeek", "Kimi")
    effort, images = ("思考", "图片输入") if zh else ("Effort", "Images")
    items = [
        text("切换模型" if zh else "Switch model", 60, 55, 18, INK, 500),
        icon(ARTWORK["close"], 564, 40, 16, SECONDARY),
        rect(60, 68, 520, 34, 11, stroke=BLUE, strokeWidth=1.4),
        icon(ARTWORK["search"], 73, 77, 16, MUTED),
        text("搜索模型或提供商…" if zh else "Search models or providers…", 100, 91, 15, MUTED),
        line(60, 141, 580, 141, RULE),
        text("Kimi K2.5", 72, 163, 16, INK, 500),
        text(f"Kimi · 256k ctx · {effort} · {images}", 72, 183, 14, MUTED),
        icon(ARTWORK["star"], 522, 158, 22, "#F59E0B", box=24, stroke=0),
        text("DeepSeek V4 Pro", 72, 209, 16, INK, 500),
        text(f"DeepSeek · 1M ctx · {effort}", 72, 229, 14, MUTED),
        icon(CHECK, 552, 206, 18, INK, stroke=1.8),
        line(60, 239, 580, 239, RULE),
        text("Esc", 72, 262, 14, MUTED),
        text("关闭" if zh else "close", 105, 262, 14, MUTED),
        text("收藏的模型置顶，并加入快捷菜单" if zh else "Favorites first, also in the quick menu",
             568, 262, 14, MUTED, anchor="end"),
    ]
    x = 60
    for tab in tabs:
        width = round(text_width(tab, 15, 500) + 24, 2)
        if tab == tabs[0]:
            items.append(rect(x, 111, width, 29, 8, FILL))
        items.append(text(tab, x + 12, 131, 15, INK if tab == tabs[0] else SECONDARY, 500))
        x += width + 4
    return items
