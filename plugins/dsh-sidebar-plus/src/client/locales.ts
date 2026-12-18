export const NS = 'sidebarPlus';

export const zh = {
  'settings.sidebar': '侧边栏行为',
  'settings.delays': '悬停预览延迟',
  'pin': '固定左侧边栏',
  'workspaceActivity.label': '工作区运行标记',
  'workspaceActivity.hint': '工作区内有会话或子代理运行时，显示圆点或运行数量。',
  'hoverPreview.label': '悬停预览',
  'hoverPreview.hint': '侧边栏收起时，悬停或按 Alt+↓ 可临时展开，Esc 关闭。',
  'rememberCollapsed.label': '记住折叠状态',
  'rememberCollapsed.hint': '记住侧边栏的展开状态；关闭时不恢复，并清除已保存的偏好。',
  'hoverOpenDelayMs.label': '悬停打开延迟',
  'hoverOpenDelayMs.hint': '从移到展开按钮到临时展开的等待时间（0–1000 ms）。',
  'hoverCloseDelayMs.label': '悬停收起延迟',
  'hoverCloseDelayMs.hint': '移出侧边栏后收起的等待时间（0–1000 ms）。',
  'delay.invalid': '请输入 0 到 1000 之间的整数。',
  'activity.running': '有会话正在运行',
  'activity.runningCount': '有 {count} 个会话或子代理正在运行',
  'settings.failed': '保存失败，请重试。',
  'preview.degraded': '当前 DSH 版本与悬停预览所需的侧边栏契约不匹配',
  'preview.degraded.slotApi': '宿主未提供侧边栏槽位接口。',
  'preview.degraded.slotEntries': '侧边栏槽位不再恰好有一个条目。',
  'preview.degraded.slotEntry': '侧边栏条目的组件不可用。',
  'preview.degraded.slotWritable': '侧边栏条目不可写，无法接入预览。',
  'preview.degraded.slotBump': '无法让宿主重新挂载侧边栏。',
  'preview.degraded.anchor': '页面缺少侧边栏展开按钮或浮层锚点。',
};

export const en = {
  'settings.sidebar': 'Sidebar behavior',
  'settings.delays': 'Hover preview delays',
  'pin': 'Pin left sidebar',
  'workspaceActivity.label': 'Workspace activity indicator',
  'workspaceActivity.hint': 'Shows a dot or a running count on workspace rows with running sessions or subagents.',
  'hoverPreview.label': 'Preview sidebar on hover',
  'hoverPreview.hint': 'When the sidebar is collapsed, hover over its expand button or focus it and press Alt+Down to preview; press Escape to close.',
  'rememberCollapsed.label': 'Remember collapsed state',
  'rememberCollapsed.hint': 'Remember the sidebar expansion state; turning this off skips restoring it and clears the saved preference.',
  'hoverOpenDelayMs.label': 'Hover open delay',
  'hoverOpenDelayMs.hint': 'Wait after hovering the expand button before previewing (0–1000 ms).',
  'hoverCloseDelayMs.label': 'Hover close delay',
  'hoverCloseDelayMs.hint': 'Wait after leaving the sidebar before closing the preview (0–1000 ms).',
  'delay.invalid': 'Enter a whole number from 0 to 1000.',
  'activity.running': 'A session is running',
  'activity.runningCount': '{count} sessions or subagents are running',
  'settings.failed': 'Could not save the setting. Try again.',
  'preview.degraded': 'Hover preview is unavailable with this DSH version',
  'preview.degraded.slotApi': 'The host no longer exposes the sidebar slot API.',
  'preview.degraded.slotEntries': 'The sidebar slot no longer has exactly one entry.',
  'preview.degraded.slotEntry': 'The sidebar entry component is unavailable.',
  'preview.degraded.slotWritable': 'The sidebar entry is not writable, so preview cannot attach.',
  'preview.degraded.slotBump': 'The host could not be asked to remount the sidebar.',
  'preview.degraded.anchor': 'The sidebar expand button or overlay anchor is missing.',
};

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    [NS]: keyof typeof zh;
  }
}
