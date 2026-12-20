export const NS = 'dshCotTranslation';

export type Translate = (key: string, params?: Record<string, unknown>) => string;

export const en = {
  'conv.translationTitle': 'Reasoning translation',
  'field.thirdPartyTranslation': 'Translate reasoning with a third-party API',
  'hint.thirdPartyTranslation': 'Select OpenAI Chat in Reasoning translation to send expanded reasoning to the URL below. Turning this off keeps your settings.',
  'translationStatus.label': 'Third-party API translation',
  'translationStatus.on': 'Enabled',
  'translationStatus.off': 'Disabled',
  'translationStatus.open': 'Open Reasoning translation settings',
  'translation.test': 'Test connection',
  'translation.baseUrl': 'API Base URL',
  'translation.modelId': 'Model ID',
  'translation.apiKey': 'API Key',
  'translation.pending': 'Testing…',
  'translation.idle': 'The test sends “Hello” and may incur a charge.',
  'translation.saveFirst': 'Save the API settings before testing.',
  'translation.discardChanges': 'Switching will discard unsaved translation settings. Continue?',
  'translation.success': 'Connection successful',
  'translation.failed': 'Test failed. Check the URL, model, key and network.',
  'translation.failedTimeout': 'Test failed: the request timed out.',
  'translation.failedNetwork': 'Test failed: could not reach the service.',
  'translation.failedHttp': 'Test failed: the service returned HTTP {status}.',
  'translation.failedTooLarge': 'Test failed: the response exceeded the size limit.',
  'translation.failedInvalidJson': 'Test failed: the service returned invalid JSON.',
  'translation.failedIncomplete': 'Test failed: the service returned an incomplete translation.',
  'translation.failedIncompleteLength': 'Test failed: the response stopped at the length limit.',
  'translation.failedInvalidResponse': 'Test failed: the service returned an unexpected response.',
  'translation.failedNotConfigured': 'Test failed: the third-party API is not configured.',

  'state.loading': 'Loading configuration…',
  'state.unavailable': 'The Host does not serve this configuration right now.',
  'state.readOnly': 'This configuration is read-only. A higher-level profile may override it.',
  'state.translationSaveFailed': 'Couldn’t save the translation setting. The switch shows the setting currently in effect.',
  'action.retry': 'Retry',
} as const;

export const zh: Record<keyof typeof en, string> = {
  'conv.translationTitle': '思考过程翻译',
  'field.thirdPartyTranslation': '使用第三方 API 翻译思考过程',
  'hint.thirdPartyTranslation': '在「思考过程机器翻译」中选择 OpenAI Chat 后，展开的思考内容会发送至此服务。',
  'translationStatus.label': '第三方 API 翻译',
  'translationStatus.on': '已开启',
  'translationStatus.off': '未开启',
  'translationStatus.open': '前往「思考过程机器翻译」设置',
  'translation.test': '测试连通性',
  'translation.baseUrl': 'API 基础地址',
  'translation.modelId': '模型 ID',
  'translation.apiKey': 'API 密钥',
  'translation.pending': '测试中…',
  'translation.idle': '测试会发送「Hello」，可能产生费用。',
  'translation.saveFirst': '请先保存 API 地址、模型和密钥更改。',
  'translation.discardChanges': '切换开关会丢弃尚未保存的翻译设置，仍要继续吗？',
  'translation.success': '连接成功',
  'translation.failed': '测试失败，请检查地址、模型、密钥和网络。',
  'translation.failedTimeout': '测试失败：请求超时。',
  'translation.failedNetwork': '测试失败：无法连接服务。',
  'translation.failedHttp': '测试失败：服务返回 HTTP {status}。',
  'translation.failedTooLarge': '测试失败：响应超过大小上限。',
  'translation.failedInvalidJson': '测试失败：服务返回的 JSON 无法解析。',
  'translation.failedIncomplete': '测试失败：服务返回了不完整的译文。',
  'translation.failedIncompleteLength': '测试失败：响应因长度上限被截断。',
  'translation.failedInvalidResponse': '测试失败：服务返回了无法识别的响应。',
  'translation.failedNotConfigured': '测试失败：第三方 API 尚未配置。',

  'state.loading': '正在加载配置…',
  'state.unavailable': '宿主当前没有提供这份配置。',
  'state.readOnly': '当前配置只读，可能由更高层配置覆盖。',
  'state.translationSaveFailed': '翻译设置保存失败，开关仍显示当前生效的状态。',
  'action.retry': '重试',
};

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    [NS]: keyof typeof zh;
  }
}
