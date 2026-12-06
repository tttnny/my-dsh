export const NS = 'sidebarPlus';

export const zh = {
  'pin': '固定左侧边栏',
  'workspaceActivity.label': '工作区运行标记',
  'workspaceActivity.hint': '有会话正在运行时，在所属工作区和网页版的折叠侧栏按钮上显示圆点。',
  'hoverPreview.label': '悬停预览侧边栏',
  'hoverPreview.hint': '收起侧边栏后，把鼠标移到展开按钮上即可临时预览。',
  'activity.running': '有会话正在运行',
  'settings.save': '保存',
  'settings.saving': '正在保存…',
  'settings.failed': '保存失败，请重试。',
};

export const en = {
  'pin': 'Pin left sidebar',
  'workspaceActivity.label': 'Workspace activity indicator',
  'workspaceActivity.hint': 'Shows a dot on active workspace rows and in the collapsed sidebar on Web.',
  'hoverPreview.label': 'Preview sidebar on hover',
  'hoverPreview.hint': 'Hover over the collapsed sidebar button to preview the sidebar.',
  'activity.running': 'A session is running',
  'settings.save': 'Save',
  'settings.saving': 'Saving…',
  'settings.failed': 'Could not save the setting. Try again.',
};

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    [NS]: keyof typeof zh;
  }
}
