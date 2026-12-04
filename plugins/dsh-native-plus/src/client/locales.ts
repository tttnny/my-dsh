export const NS = 'nativeplus';

export const en = {
  'field.headings': 'Heading decoration',
  'field.quotes': 'Quoted blocks',
  'field.tables': 'Tables',
  'field.codeBlocks': 'Code blocks',
  'field.lists': 'List markers',
  'field.rules': 'Dividers',
  'field.changedFiles': 'Changed files card',
  'field.inlineCode': 'Inline code',
  'hint.inlineCode': 'When on, the two sub-options appear below.',
  'field.inlineCodeTint': 'Darker grey background',
  'field.inlineCodeStroke': 'Stroke and glow',
  'field.workspaceActivity': 'Workspace activity indicator',
  'hint.workspaceActivity': 'Shows a breathing dot on the workspace row while a session in it is running.',
  'activity.running': 'A session is running',

  'state.unavailable': 'The Host does not serve this configuration right now.',
  'note.scope': 'Colors are the ones DSH already ships. Each conversation decoration can be turned off on its own.',
} as const;

export const zh: Record<keyof typeof en, string> = {
  'field.headings': '标题装饰',
  'field.quotes': '引用卡片',
  'field.tables': '表格卡片',
  'field.codeBlocks': '代码块',
  'field.lists': '列表标记',
  'field.rules': '分隔线',
  'field.changedFiles': '文件改动卡片',
  'field.inlineCode': '行内代码',
  'hint.inlineCode': '打开后，下面会展开两个子项。',
  'field.inlineCodeTint': '加深灰色',
  'field.inlineCodeStroke': '描边样式',
  'field.workspaceActivity': '工作区运行标记',
  'hint.workspaceActivity': '工作区里有会话正在运行时，行尾显示呼吸圆点。',
  'activity.running': '有会话正在运行',

  'state.unavailable': '宿主当前没有提供这份配置。',
  'note.scope': '颜色全部沿用 DSH 自带的那套。正文装饰可以逐项开关。',
};
