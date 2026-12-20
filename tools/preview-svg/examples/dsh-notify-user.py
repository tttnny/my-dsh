from ui import BLUE, MUTED, bubble, circle, path, text


def scene(zh):
    return [
        *bubble("检查一下发布说明里的链接。" if zh else "Check the links in the release notes."),
        path("M75 112h9l5 5v12H75z M84 112v5h5 M79 121h6 M79 125h4", MUTED, 1.4, linejoin="round"),
        text("已读取文件" if zh else "Read files", 102, 126, 16, MUTED),
        text("发现两条失效链接" if zh else "Found two broken links", 72, 162, 19, BLUE, 500),
        circle(81, 198, 6.5, stroke=MUTED, strokeWidth=1.6),
        path("M86 203l5 5", MUTED, 1.6, linecap="round"),
        text("已搜索网页" if zh else "Searched the web", 102, 205, 16, MUTED),
        text("已找到两篇文档的新地址" if zh else "Found both pages at their new URLs", 72, 241, 19, BLUE, 500),
    ]
