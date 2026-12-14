export const NS = 'claudeFonts';

export const en = {
  title: 'Font roles',
  'hint.savedFonts': 'Fonts saved in Appearance take priority; bundled fonts are inserted before generic families. The sample updates as you toggle.',
  'field.serif': 'Serif for assistant replies',
  'field.sans': 'Sans serif for interface and input',
  'field.mono': 'Monospace for code',
  'field.preload': 'Preload first-screen Latin fonts',
  'hint.preload': 'Preloads the Anthropic Latin fonts of enabled roles; turn off to download them only when used.',
  'preview.title': 'Live sample',
  'preview.prose': 'Serif · The quick brown fox explores the unknown.',
  'preview.ui': 'Sans · Settings / Send / Search 界面与输入',
  'preview.code': 'Mono · const answer = 42; // 代码',
  'state.unavailable': 'The Host does not serve this configuration right now.',
  'state.saveFailed': 'Couldn’t save the setting. The switch returned to the active value.',
  'action.retry': 'Retry',
} as const;

export const zh: Record<keyof typeof en, string> = {
  title: '字体角色',
  'hint.savedFonts': '外观设置中已保存的字体优先，随包字体补在通用族之前；样张随开关即时变化。',
  'field.serif': '助手回复使用衬线体',
  'field.sans': '界面与输入使用无衬线体',
  'field.mono': '代码使用等宽体',
  'field.preload': '预加载首屏西文字体',
  'hint.preload': '预载已启用角色的 Anthropic 西文字体；关闭后用到时再下载。',
  'preview.title': '实时样张',
  'preview.prose': '衬线 · 探索未至之境，The quick brown fox.',
  'preview.ui': '无衬线 · 设置 / 发送 / 搜索 Settings',
  'preview.code': '等宽 · const answer = 42; // 代码',
  'state.unavailable': '宿主当前没有提供这份配置。',
  'state.saveFailed': '保存失败，开关已恢复为当前生效的设置。',
  'action.retry': '重试',
};
