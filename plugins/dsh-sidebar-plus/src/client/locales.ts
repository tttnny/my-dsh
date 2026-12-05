export const NS = 'sidebarPlus';

export const zh = {
  'pin': '固定左侧边栏',
  'activity.label': '工作区运行标记',
  'activity.hint': '工作区里有会话正在运行时，行尾显示呼吸圆点。',
  'activity.running': '有会话正在运行',
  'settings.save': '保存',
  'settings.saving': '正在保存…',
  'settings.failed': '保存失败，请重试。',
};

export const en = {
  'pin': 'Pin left sidebar',
  'activity.label': 'Workspace activity indicator',
  'activity.hint': 'Shows a pulsing dot on workspace rows with a running session.',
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
