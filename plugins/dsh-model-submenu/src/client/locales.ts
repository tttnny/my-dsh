
export const NS = 'modelSubmenu'

export type ModelSubmenuLocaleKey =
  | 'status.loading'
  | 'status.empty'
  | 'status.failed'
  | 'status.providerFailed'
  | 'action.reload'
  | 'error.action'
  | 'error.sessionInUse'
  | 'picker.title'
  | 'picker.browseAll'
  | 'picker.quick'
  | 'picker.close'
  | 'picker.search'
  | 'picker.searchEmpty'
  | 'picker.showMore'
  | 'picker.all'
  | 'picker.favorite'
  | 'picker.unfavorite'
  | 'picker.hintFavorites'
  | 'picker.recent'
  | 'picker.favorites'
  | 'picker.cleanupStale'
  | 'meta.effort'
  | 'meta.images'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    modelSubmenu: ModelSubmenuLocaleKey
  }
}

export const zh: Record<ModelSubmenuLocaleKey, string> = {
  'status.loading': '正在加载模型…',
  'status.empty': '没有可用的模型。',
  'status.failed': '模型列表加载失败：{message}',
  'status.providerFailed': '{name} 加载失败：{message}',
  'action.reload': '重新加载',
  'error.action': '模型操作失败：{message}',
  'error.sessionInUse': '当前会话已被占用，可能是其他正在运行的 DSH 导致的（如其他 dsh web、桌面端），请退出其他正在运行的 DSH 后重试。',
  'picker.title': '切换模型',
  'picker.browseAll': '浏览全部模型',
  'picker.quick': '快捷切换模型',
  'picker.close': '关闭',
  'picker.search': '搜索模型或提供商…',
  'picker.searchEmpty': '没有匹配的模型。',
  'picker.showMore': '显示更多',
  'picker.all': '全部',
  'picker.favorite': '收藏 {model}',
  'picker.unfavorite': '取消收藏 {model}',
  'picker.hintFavorites': '收藏的模型置顶，并加入快捷菜单',
  'picker.recent': '最近使用',
  'picker.favorites': '收藏',
  'picker.cleanupStale': '清理失效记录（{count}）',
  'meta.effort': '思考',
  'meta.images': '图片输入',
}

export const en: Record<ModelSubmenuLocaleKey, string> = {
  'status.loading': 'Loading models…',
  'status.empty': 'No models available.',
  'status.failed': 'Model list failed to load: {message}',
  'status.providerFailed': '{name} failed to load: {message}',
  'action.reload': 'Reload',
  'error.action': 'Model operation failed: {message}',
  'error.sessionInUse': 'This session is already in use, possibly by another running DSH instance (such as dsh web or the desktop app). Quit other running DSH instances and try again.',
  'picker.title': 'Switch model',
  'picker.browseAll': 'Browse all models',
  'picker.quick': 'Quick model selection',
  'picker.close': 'Close',
  'picker.search': 'Search models or providers…',
  'picker.searchEmpty': 'No matching models.',
  'picker.showMore': 'Show more',
  'picker.all': 'All',
  'picker.favorite': 'Favorite {model}',
  'picker.unfavorite': 'Remove {model} from favorites',
  'picker.hintFavorites': 'Favorites first, also in the quick menu',
  'picker.recent': 'Recently used',
  'picker.favorites': 'Favorites',
  'picker.cleanupStale': 'Clean up stale records ({count})',
  'meta.effort': 'Effort',
  'meta.images': 'Images',
}
