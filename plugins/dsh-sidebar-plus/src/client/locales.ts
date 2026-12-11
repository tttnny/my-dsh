export const NS = 'sidebarPlus';

export const zh = {
  'pin': '固定左侧边栏',
  'workspaceActivity.label': '工作区运行标记',
  'workspaceActivity.hint': '工作区内有会话运行时，显示圆点。',
  'hoverPreview.label': '悬停预览',
  'hoverPreview.hint': '侧边栏收起时，悬停在展开按钮上可临时展开。',
  'activity.running': '有会话正在运行',
  'settings.failed': '保存失败，请重试。',
};

export const en = {
  'pin': 'Pin left sidebar',
  'workspaceActivity.label': 'Workspace activity indicator',
  'workspaceActivity.hint': 'Shows a dot on workspace rows with running sessions.',
  'hoverPreview.label': 'Preview sidebar on hover',
  'hoverPreview.hint': 'When the sidebar is collapsed, hover over its expand button.',
  'activity.running': 'A session is running',
  'settings.failed': 'Could not save the setting. Try again.',
};

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    [NS]: keyof typeof zh;
  }
}
