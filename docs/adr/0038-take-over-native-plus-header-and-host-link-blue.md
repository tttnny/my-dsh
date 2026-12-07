# 原生增强接管会话头部并统一用宿主链接蓝

会话头部的标签、更多操作与右侧工具原来分两行。插件现在用宿主发布的 `data-conversation-tabs`、`data-context-menu-trigger`、`data-conversation-header-corner` 定位，把标题行与工具簇拍平成一行：标签靠右、更多操作回到模式标签旁、头部从 76px 收到约 50px。只改排版，不移动 DOM、不改宿主事件；没有标签的会话保持宿主原样。头部布局有独立开关，投影为 `data-np-header-tabs`。

标题与列表标记不再沿用饱和蓝阶，统一取宿主的链接蓝 `--dsw-alias-link`。v1 评审要求“只换色”，链接蓝是宿主链接与主按钮的颜色，视觉上与界面一致。代价是浅色下 4.23:1，低于 WCAG AA 的 4.5，与宿主链接自身的对比度相同；`test-tokens.mjs` 按浅色 4.2:1、深色 4.5:1 守住下限，不把 AA 当作本插件的承诺。

面板底色 `#F4F4F4` 是插件唯一自有的颜色，深色换成 `--dsw-static-neutral-850`。宿主没有同值令牌，最近的是 `--dsw-static-neutral-100`（`#F5F5F5`）；`test-tokens.mjs` 的色值守卫只允许这一处例外，其余颜色仍必须来自宿主令牌。presented 文件卡片有独立开关「presented 文件卡片」，投影为 `data-np-presented-files`；「文件改动卡片」只控制 `data-changed-files` 那张。

ADR 0008 关于正文选择器与令牌的约定继续有效；其中“仅调整助手正文的排版”和“标题沿用宿主饱和蓝阶”两句由本 ADR 取代。
