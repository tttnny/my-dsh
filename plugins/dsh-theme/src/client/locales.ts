export const NS = 'dshTheme';

export type Translate = (key: string, params?: Record<string, unknown>) => string;

export const en = {
  'appearance.title': 'Appearance',
  'field.palette': 'Color scheme',
  'palette.native': 'DSH native',
  'palette.warm': 'Warm white',
  'palette.green': 'Eye-care green',
  'hint.palette': 'Only applies to light mode. Dark and system appearance follow Settings → General → Appearance.',
  'field.fontPreset': 'Font',
  'fontPreset.native': 'DSH native font',
  'fontPreset.claude': 'Claude font',
  'preview.fontSample': 'Aa Explore the unknown · 探索未至之境 · const answer = 42;',

  'conv.chatTitle': 'Chat & file styles',
  'field.blocks': 'Block content cards',
  'hint.blocks': 'Rounded frame for tables and soft shadow for images. Quotes and text follow native DSH styles.',
  'field.codeBlocks': 'Code blocks',
  'hint.codeBlocks': 'Code card with tinted banner, hairline divider and line number color.',
  'field.bubbles': 'User message bubbles',
  'hint.bubbles': 'Border and text hierarchy for user and steering bubbles (including sending and queued messages) and question replies.',
  'field.changedFiles': 'Delivered file cards',
  'hint.changedFiles': 'Border, shadow, hover and diff colors for edited and presented file cards.',

  'conv.behaviorTitle': 'Interface & sidebar behavior',
  'field.headerTabs': 'Single-row header',
  'hint.headerTabs': 'Places session header tabs on one row on wide panes with pill selection; works independently.',
  'workspaceActivity.label': 'Workspace activity indicator',
  'workspaceActivity.hint': 'Shows a dot or a running count on workspace rows with running sessions or subagents.',
  'hoverPreview.label': 'Preview sidebar on hover',
  'hoverPreview.hint': 'When the sidebar is collapsed, hover its expand button or focus it and press Alt+Down; press Escape to close.',

  'conv.previewTitle': 'Style preview',
  'preview.imageAlt': 'Preview image',
  'preview.changedFiles': 'Edited 1 file',
  'preview.markdown': '## Project checks\n\nRun `pnpm check` before committing.\n\n> Fix any failures before continuing.\n\n- Review the changes\n- Check the output\n\n| Check | Result |\n| --- | --- |\n| Type check | Passed |\n\n```sh\npnpm check\n```',
  'preview.copy': 'Copy code',
  'preview.copied': 'Copied',
  'preview.footnotes': 'Footnotes',

  pin: 'Pin left sidebar',
  'activity.running': 'A session is running',
  'activity.runningCount': '{count} sessions or subagents are running',
  'preview.degraded': 'Hover preview is unavailable with this DSH version',
  'preview.degraded.slotApi': 'The host no longer exposes the sidebar slot API.',
  'preview.degraded.slotEntries': 'The sidebar slot no longer has exactly one entry.',
  'preview.degraded.slotEntry': 'The sidebar entry component is unavailable.',
  'preview.degraded.slotWritable': 'The sidebar entry is not writable, so preview cannot attach.',
  'preview.degraded.slotBump': 'The host could not be asked to remount the sidebar.',
  'preview.degraded.anchor': 'The sidebar expand button or overlay anchor is missing.',

  'state.unavailable': 'The Host does not serve this configuration right now.',
  'state.readOnly': 'This configuration is read-only. A higher-level profile may override it.',
  'state.saveFailed': 'Couldn’t save the setting. Retry or choose another value.',
  'action.retry': 'Retry',
  'action.resetDefault': 'Reset to defaults',
} as const;

export const zh: Record<keyof typeof en, string> = {
  'appearance.title': '外观',
  'field.palette': '配色方案',
  'palette.native': 'DSH原生',
  'palette.warm': '暖白',
  'palette.green': '护眼绿',
  'hint.palette': '仅浅色生效；深色/跟随系统由「设置 → 通用 → 外观」决定。',
  'field.fontPreset': '字体',
  'fontPreset.native': 'DSH 原生字体',
  'fontPreset.claude': 'Claude 字体',
  'preview.fontSample': 'Aa 探索未至之境 Explore · const answer = 42; 代码',

  'conv.chatTitle': '聊天与文件样式',
  'field.blocks': '块级内容卡片',
  'hint.blocks': '表格圆角外框与图片柔和阴影；引用与正文保持 DSH 原生样式。',
  'field.codeBlocks': '代码块样式',
  'hint.codeBlocks': '圆角代码卡片、标题栏底色、发丝分隔线与行号颜色。',
  'field.bubbles': '用户消息气泡',
  'hint.bubbles': '用户、引导消息（含发送中与排队消息）及提问回复气泡的描边与文字层次。',
  'field.changedFiles': '交付文件卡片',
  'hint.changedFiles': '变更与呈现文件卡片的边框、阴影、悬停与统计颜色。',

  'conv.behaviorTitle': '界面与侧边栏行为',
  'field.headerTabs': '单行会话头',
  'hint.headerTabs': '宽屏下将会话标签排成一行并用药丸底色标记选中，独立生效。',
  'workspaceActivity.label': '工作区运行标记',
  'workspaceActivity.hint': '工作区内有会话或子代理运行时，显示圆点或运行数量。',
  'hoverPreview.label': '左侧栏悬停预览',
  'hoverPreview.hint': '侧边栏收起时，悬停或按 Alt+↓ 可临时展开，Esc 关闭。',

  'conv.previewTitle': '样式预览',
  'preview.imageAlt': '示例图片',
  'preview.changedFiles': '已编辑 1 个文件',
  'preview.markdown': '## 项目检查\n\n提交前运行 `pnpm check`。\n\n> 请先修复检查失败的项目。\n\n- 审查改动\n- 检查输出\n\n| 检查 | 结果 |\n| --- | --- |\n| 类型检查 | 通过 |\n\n```sh\npnpm check\n```',
  'preview.copy': '复制代码',
  'preview.copied': '已复制',
  'preview.footnotes': '脚注',

  pin: '固定左侧边栏',
  'activity.running': '有会话正在运行',
  'activity.runningCount': '有 {count} 个会话或子代理正在运行',
  'preview.degraded': '当前 DSH 版本与悬停预览所需的侧边栏契约不匹配',
  'preview.degraded.slotApi': '宿主未提供侧边栏槽位接口。',
  'preview.degraded.slotEntries': '侧边栏槽位不再恰好有一个条目。',
  'preview.degraded.slotEntry': '侧边栏条目的组件不可用。',
  'preview.degraded.slotWritable': '侧边栏条目不可写，无法接入预览。',
  'preview.degraded.slotBump': '无法让宿主重新挂载侧边栏。',
  'preview.degraded.anchor': '页面缺少侧边栏展开按钮或浮层锚点。',

  'state.unavailable': '宿主当前没有提供这份配置。',
  'state.readOnly': '当前配置只读，可能由更高层配置覆盖。',
  'state.saveFailed': '没有保存成功。请重试或换一个值。',
  'action.retry': '重试',
  'action.resetDefault': '恢复默认值',
};

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    [NS]: keyof typeof zh;
  }
}
