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

  'state.unavailable': 'The Host does not serve this configuration right now.',
  'state.loading': 'Loading configuration…',
  'state.saveFailed': 'Some changes couldn’t be saved. The preview still shows your draft.',
  'action.retry': 'Retry',
  'preview.title': 'Markdown preview',
  'preview.markdown': '## Project checks\n\nRun `pnpm check` before committing.\n\n> Fix any failures before continuing.\n\n- Review the changes\n- Check the output\n\n| Check | Result |\n| --- | --- |\n| Type check | Passed |\n\n---\n\n```sh\npnpm check\n```',
  'preview.copy': 'Copy code',
  'preview.copied': 'Copied',
  'preview.footnotes': 'Footnotes',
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

  'state.unavailable': '宿主当前没有提供这份配置。',
  'state.loading': '正在加载配置…',
  'state.saveFailed': '部分更改保存失败，预览仍显示你的草稿。',
  'action.retry': '重试',
  'preview.title': 'Markdown 预览',
  'preview.markdown': '## 项目检查\n\n提交前运行 `pnpm check`。\n\n> 请先修复检查失败的项目。\n\n- 审查改动\n- 检查输出\n\n| 检查 | 结果 |\n| --- | --- |\n| 类型检查 | 通过 |\n\n---\n\n```sh\npnpm check\n```',
  'preview.copy': '复制代码',
  'preview.copied': '已复制',
  'preview.footnotes': '脚注',
};
