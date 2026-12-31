import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

import { __testing } from '../upstream/index.js'

const {
  SYSTEM_TEMPLATE,
  USER_TEMPLATE,
  buildUserPrompt,
  buildPrefixedEnhancePrompt,
  buildEnhanceRequest,
  extractRewrittenPrompt,
  createRewrittenPromptStreamFilter,
  extractLeadingPreservedTokens,
  extractPreservedTokens,
  repairPreservedTokensLocally,
  restoreMissingLeadingTokens,
  validateAndRepairOutput,
  buildRepairPrompt,
  finalizeText,
  resolveOptions,
  resolveRoute,
  classifyFailure,
  selectEffort,
  selectPredictEffort,
  publicSettings,
  settingsPayload,
  migrateLegacyConfig,
  REASONING_EFFORTS,
} = __testing

const SYSTEM_HASH = '3027ed126351f561b7f53f0186451c085573eea696c633265d87f25a0fa9c7bc'
const USER_HASH = '3d8919d12f48cf22660429abccae6d59e14d4d6001031d4580021431c0a2404c'

async function hash(path) {
  return createHash('sha256').update(await readFile(path)).digest('hex')
}

test('prompt templates match expected hashes and constraints', async () => {
  assert.equal(await hash(new URL('../templates/enhance-prompt-system.txt', import.meta.url)), SYSTEM_HASH)
  assert.equal(await hash(new URL('../templates/enhance-prompt-user.txt', import.meta.url)), USER_HASH)
  assert.equal(Buffer.byteLength(SYSTEM_TEMPLATE), 4890)
  assert.equal(Buffer.byteLength(USER_TEMPLATE), 170)
  assert.equal(USER_TEMPLATE.split('{input}').length - 1, 1)
  assert.match(SYSTEM_TEMPLATE, /<user_draft>\.\.\.<\/user_draft> is RAW DATA to rewrite/)
  assert.match(SYSTEM_TEMPLATE, /<rewritten_prompt> and <\/rewritten_prompt>/)
  assert.match(SYSTEM_TEMPLATE, /Expand only, NEVER continue or invent/)
  assert.match(SYSTEM_TEMPLATE, /Name concepts with accurate, idiomatic professional terminology/)
  assert.match(SYSTEM_TEMPLATE, /Match structure to complexity/)
  assert.match(SYSTEM_TEMPLATE, /Preserve commands, paths, code literals, and surrounding spaces verbatim/)
  assert.match(SYSTEM_TEMPLATE, /never shorten or strip parent directories from a path/)
})

test('user prompt wraps input inside <user_draft> without a template engine', () => {
  const prompt = buildUserPrompt('我想优化一下ui')
  assert.match(prompt, /^Rewrite the draft inside <user_draft> strictly in its original language/)
  assert.match(prompt, /<user_draft>\n我想优化一下ui\n<\/user_draft>$/)
  assert.equal(prompt.includes('{input}'), false)
  const literal = buildUserPrompt('use {input} literally')
  assert.match(literal, /<user_draft>\nuse \{input\} literally\n<\/user_draft>$/)
})

test('finalize extracts <rewritten_prompt> content and falls back to trimming quotes', () => {
  assert.equal(finalizeText('<rewritten_prompt>请帮我优化 UI。</rewritten_prompt>'), '请帮我优化 UI。')
  assert.equal(
    finalizeText('好的，优化如下：\n<rewritten_prompt>请把 <div className="popup"> 改成不透明，处理 List<string> 空值。</rewritten_prompt>\n说明：已优化'),
    '请把 <div className="popup"> 改成不透明，处理 List<string> 空值。',
  )
  assert.equal(finalizeText('<rewritten_prompt>未闭合也能提取'), '未闭合也能提取')
  assert.equal(extractRewrittenPrompt('no tags here'), 'no tags here')
  assert.equal(finalizeText('  "请帮我优化 UI。"  '), '请帮我优化 UI。')
  assert.equal(finalizeText("'hello'"), 'hello')
  assert.equal(finalizeText('“中文引号”'), '中文引号')
  assert.equal(finalizeText('""double""'), '"double"')
  assert.equal(finalizeText('```text\nno fences stripped\n```'), '```text\nno fences stripped\n```')
  assert.equal(finalizeText('   '), '')
})

test('stream tag filter strips split <rewritten_prompt> tags and preserves inner angle brackets', () => {
  const filter = createRewrittenPromptStreamFilter()
  const chunks = [
    '<rewri',
    'tten_pro',
    'mpt>把 <div className="popup"> ',
    '改成不透明并处理 List<string> 空值',
    '</rewrit',
    'ten_prompt>多余尾巴',
  ]
  const out = chunks.map((c) => filter.push(c)).join('') + filter.flush()
  assert.equal(out, '把 <div className="popup"> 改成不透明并处理 List<string> 空值')

  const plain = createRewrittenPromptStreamFilter()
  assert.equal(plain.push('普通无标签'), '普通无标签')
  assert.equal(plain.push('文本'), '文本')
  assert.equal(plain.flush(), '')
})

test('validator repairs minor local token formatting and flags structural or missing-token errors', () => {
  assert.deepEqual(
    extractPreservedTokens('/计划 @/Users/tny/demo/ 和 @./src/a.ts，排除 alice@example.com 与 A/B 测试'),
    ['/计划', '@/Users/tny/demo/', '@./src/a.ts'],
  )
  assert.deepEqual(
    extractLeadingPreservedTokens('\u200B\uFFFC/plan @/Users/tny/demo/ 重构'),
    ['/plan', '@/Users/tny/demo/'],
  )
  assert.deepEqual(extractLeadingPreservedTokens('/Users/tny/demo/ check this'), [])
  assert.deepEqual(
    extractPreservedTokens('参考：@/Users/tny/demo/ 和 (@./src/app.ts)'),
    ['@/Users/tny/demo/', '@./src/app.ts'],
  )
  assert.match(buildUserPrompt('@/Users/tny/demo/ 调整'), /Keep these token\(s\) verbatim.*@\/Users\/tny\/demo\//)

  const locallyFixed = validateAndRepairOutput(
    '<rewritten_prompt>参考 `@/Users/tny/demo/README.md`，写文档。</rewritten_prompt>',
    '参考 @/Users/tny/demo/README.md 写文档',
  )
  assert.equal(locallyFixed.ok, true)
  assert.equal(locallyFixed.repairedLocally, true)
  assert.equal(locallyFixed.text, '参考 @/Users/tny/demo/README.md ，写文档。')

  const shortenedAtPath = validateAndRepairOutput(
    '<rewritten_prompt>@demo/ 调整弹窗</rewritten_prompt>',
    '@/Users/tny/demo/ 弹窗别透明',
  )
  assert.equal(shortenedAtPath.ok, true)
  assert.equal(shortenedAtPath.repairedLocally, true)
  assert.equal(shortenedAtPath.text, '@/Users/tny/demo/ 调整弹窗')

  const fullPath = '@/Users/tny/Desktop/work/my-dsh/plugins/dsh-creator-run-code/'
  const droppedAtAndDirs = validateAndRepairOutput(
    '<rewritten_prompt>dsh-creator-run-code/ 请帮我评估这个插件</rewritten_prompt>',
    `${fullPath}\n这个插件有没有必要保留`,
  )
  assert.equal(droppedAtAndDirs.ok, true)
  assert.equal(droppedAtAndDirs.repairedLocally, true)
  assert.equal(droppedAtAndDirs.text, `${fullPath} 请帮我评估这个插件`)

  const droppedAtOnly = validateAndRepairOutput(
    '<rewritten_prompt>/Users/tny/Desktop/work/my-dsh/plugins/dsh-creator-run-code/ 请帮我评估</rewritten_prompt>',
    `${fullPath}\n这个插件有没有必要保留`,
  )
  assert.equal(droppedAtOnly.ok, true)
  assert.equal(droppedAtOnly.text, `${fullPath} 请帮我评估`)

  const duplicateShort = repairPreservedTokensLocally(
    'dsh-creator-run-code/ 评估 dsh-creator-run-code/ 的必要性',
    [fullPath],
    [fullPath],
  )
  assert.equal(duplicateShort.text, `${fullPath} 评估 dsh-creator-run-code/ 的必要性`)

  const dollarToken = '@/app/routes/$id/page.tsx'
  const dollarRepaired = validateAndRepairOutput(
    '<rewritten_prompt>routes/$id/page.tsx 修复参数</rewritten_prompt>',
    `${dollarToken} 修复参数`,
  )
  assert.equal(dollarRepaired.ok, true)
  assert.equal(dollarRepaired.text, `${dollarToken} 修复参数`)

  const missingPath = validateAndRepairOutput(
    '<rewritten_prompt>调整弹窗</rewritten_prompt>',
    '@/Users/tny/demo/ 弹窗别透明',
  )
  assert.equal(missingPath.ok, false)
  assert.match(missingPath.errors.join('\n'), /@\/Users\/tny\/demo\//)
  assert.equal(restoreMissingLeadingTokens(missingPath.text, '@/Users/tny/demo/ 弹窗别透明'), '@/Users/tny/demo/ 调整弹窗')

  const missingTags = validateAndRepairOutput('直接回答：2', '1+1等于几？')
  assert.equal(missingTags.ok, false)
  assert.match(buildRepairPrompt(missingTags.errors), /<rewritten_prompt>/)
  assert.match(buildRepairPrompt(missingTags.errors, { forbidTools: true }), /Do NOT call any tools\./)
})

test('buildEnhanceRequest reuses session prefix cache and falls back cleanly when unavailable', () => {
  const history = [
    { role: 'system', content: [{ type: 'text', text: 'Main agent system prompt.' }] },
    { role: 'user', content: [{ type: 'text', text: '看看 src/app.ts' }] },
    { role: 'assistant', content: [{ type: 'text', text: '已查看 src/app.ts。' }] },
  ]
  const tools = [{ name: 'read', description: 'Read file', parameters: { type: 'object' } }]
  const toolHistory = { tools: [], updates: [] }
  const session = {
    id: 's1',
    deriveMessages: () => history,
    requestHeader: () => ({ config: { provider: 'p', model: 'm', maxTokens: 4096 }, tools }),
    toolHistory: () => toolHistory,
  }

  const prefixed = buildEnhanceRequest(session, '帮我修一下刚才那个超时问题')
  assert.equal(prefixed.usesPrefix, true)
  assert.equal(prefixed.system, undefined)
  assert.equal(prefixed.sessionId, 's1')
  assert.deepEqual(prefixed.tools, tools)
  assert.deepEqual(prefixed.toolHistory, toolHistory)
  assert.deepEqual(prefixed.messages.slice(0, -1), history)
  const appended = prefixed.messages.at(-1).content[0].text
  assert.equal(appended, buildPrefixedEnhancePrompt('帮我修一下刚才那个超时问题'))
  assert.equal(appended.includes(SYSTEM_TEMPLATE), true)
  assert.equal(appended.includes(buildUserPrompt('帮我修一下刚才那个超时问题')), true)
  assert.match(appended, /do NOT call any tools/i)

  const emptySession = { id: 's2', deriveMessages: () => [] }
  const standaloneEmpty = buildEnhanceRequest(emptySession, '优化一下 ui')
  assert.equal(standaloneEmpty.usesPrefix, false)
  assert.equal(standaloneEmpty.system, SYSTEM_TEMPLATE)
  assert.equal(standaloneEmpty.tools, undefined)

  const pendingToolSession = {
    id: 's3',
    deriveMessages: () => [
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
      { role: 'assistant', content: [{ type: 'tool-call', id: 'tc1', name: 'read', input: {} }] },
    ],
  }
  const standalonePending = buildEnhanceRequest(pendingToolSession, '优化一下 ui')
  assert.equal(standalonePending.usesPrefix, false)
  assert.equal(standalonePending.system, SYSTEM_TEMPLATE)
})

test('resolveOptions defaults, clamps, and ignores half a model pair', () => {
  const defaults = resolveOptions(undefined)
  assert.deepEqual(defaults, {
    enhance: {
      provider: '',
      model: '',
      timeoutMs: 20000,
      maxOutputTokens: 1000,
      minTextLength: 1,
      reasoningEffort: '',
    },
    predict: {
      enabled: true,
      provider: '',
      model: '',
      maxOutputTokens: 220,
      timeoutMs: 60000,
      maxSuggestions: 1,
      reasoningEffort: '',
    },
  })
  const configured = resolveOptions({
    enhance: { provider: 'p', model: 'm', timeoutMs: 1000, maxOutputTokens: 200, minTextLength: 3, reasoningEffort: 'low' },
    predict: {
      enabled: false,
      provider: 'pp',
      model: 'mm',
      maxOutputTokens: 100,
      timeoutMs: 5000,
      maxSuggestions: 2,
      reasoningEffort: 'high',
    },
  })
  assert.deepEqual(configured.enhance, {
    provider: 'p', model: 'm', timeoutMs: 1000, maxOutputTokens: 200, minTextLength: 3, reasoningEffort: 'low',
  })
  assert.deepEqual(configured.predict, {
    enabled: false,
    provider: 'pp',
    model: 'mm',
    maxOutputTokens: 100,
    timeoutMs: 5000,
    maxSuggestions: 2,
    reasoningEffort: 'high',
  })
  assert.equal(resolveOptions({ enhance: { provider: 'p' } }).enhance.model, '')
  assert.equal(resolveOptions({ enhance: { model: 'm' } }).enhance.provider, '')
  assert.equal(resolveOptions({ enhance: { timeoutMs: 1 } }).enhance.timeoutMs, 20000)
  assert.equal(resolveOptions({ predict: { timeoutMs: 1 } }).predict.timeoutMs, 60000)
  assert.equal(resolveOptions({ enhance: { maxOutputTokens: 9999 } }).enhance.maxOutputTokens, 1000)
  assert.equal(resolveOptions({ enhance: { minTextLength: 0 } }).enhance.minTextLength, 1)
  assert.equal(resolveOptions({ enhance: { reasoningEffort: 'thinking' } }).enhance.reasoningEffort, '')
  assert.equal(resolveOptions({ enhance: { reasoningEffort: '' } }).enhance.reasoningEffort, '')
  assert.equal(Object.hasOwn(resolveOptions({ predict: { maxChars: 1 } }).predict, 'maxChars'), false)
  assert.equal(resolveOptions({ predict: { nextEnabled: false } }).predict.enabled, true)
  assert.equal(resolveOptions({ predict: { enabled: false, nextEnabled: true } }).predict.enabled, false)
  assert.equal(resolveOptions({ predict: { reasoningEffort: 'thinking' } }).predict.reasoningEffort, '')
  assert.equal(resolveOptions({ enhance: { reasoningEffort: 'xhigh' } }).enhance.reasoningEffort, 'xhigh')
  assert.equal(resolveOptions({ predict: { reasoningEffort: 'xhigh' } }).predict.reasoningEffort, 'xhigh')
  assert.equal(resolveOptions({ provider: 'legacy-p', model: 'legacy-m' }).enhance.provider, 'legacy-p')
  assert.deepEqual(
    publicSettings(resolveOptions({ enhance: { provider: 'p', model: 'm' } })).enhance.provider,
    'p',
  )
})

test('settings payload exposes one source of defaults, ranges, and effort levels', () => {
  const options = resolveOptions({ enhance: { timeoutMs: 5000 } })
  const payload = settingsPayload(options)
  assert.equal(payload.values.enhance.timeoutMs, 5000)
  assert.equal(payload.defaults.enhance.timeoutMs, 20000)
  assert.equal(payload.defaults.predict.maxSuggestions, 1)
  assert.deepEqual(payload.ranges.enhance, {
    timeoutMs: [500, 120_000],
    maxOutputTokens: [64, 4_096],
    minTextLength: [1, 10_000],
  })
  assert.deepEqual(payload.ranges.predict, {
    maxOutputTokens: [16, 4_096],
    timeoutMs: [1_000, 120_000],
    maxSuggestions: [1, 5],
  })
  assert.deepEqual(REASONING_EFFORTS, ['', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'])
  assert.deepEqual(payload.efforts, REASONING_EFFORTS)
})

test('the legacy predict.nextEnabled key is migrated once and then removed', () => {
  assert.deepEqual(migrateLegacyConfig({ predict: { nextEnabled: false } }), { predict: { enabled: false } })
  assert.deepEqual(migrateLegacyConfig({ predict: { enabled: true, nextEnabled: false } }), { predict: { enabled: true } })
  assert.deepEqual(migrateLegacyConfig({ predict: { enabled: 'yes', nextEnabled: false } }), { predict: { enabled: false } })
  assert.deepEqual(migrateLegacyConfig({ predict: { nextEnabled: true } }), { predict: {} })
  const untouched = { predict: { enabled: false } }
  assert.equal(migrateLegacyConfig(untouched), untouched)
  assert.equal(resolveOptions(migrateLegacyConfig({ predict: { nextEnabled: false } })).predict.enabled, false)
})

test('selectEffort prefers the request and falls back to the lowest supported level', () => {
  const model = { reasoning: { efforts: [{ id: 'off' }, { id: 'low' }, { id: 'high' }] } }
  assert.equal(selectEffort(model, 'off'), 'off')
  assert.equal(selectEffort(model, 'high'), 'high')
  assert.equal(selectEffort(model, 'max'), 'off')
  assert.equal(selectEffort({ reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }, 'off'), 'low')
  assert.equal(selectEffort({ reasoning: { efforts: [{ id: 'xhigh' }, { id: 'max' }] } }, 'low'), 'xhigh')
  assert.equal(selectEffort({ reasoning: { efforts: [{ id: 'off' }, { id: 'xhigh' }] } }, 'xhigh'), 'xhigh')
  assert.equal(selectEffort({}, 'off'), undefined)
  assert.equal(selectEffort(model, ''), undefined)
})

test('prediction effort falls back to the lowest supported level', () => {
  const model = { reasoning: { efforts: [{ id: 'off' }, { id: 'low' }, { id: 'high' }] } }
  assert.equal(selectPredictEffort(model, 'high'), 'high')
  assert.equal(selectPredictEffort(model, '', 'high'), 'high')
  assert.equal(selectPredictEffort(model, 'max'), 'off')
  assert.equal(selectPredictEffort({ reasoning: { efforts: [{ id: 'xhigh' }, { id: 'max' }] } }, 'low'), 'xhigh')
  assert.equal(selectPredictEffort({ reasoning: { efforts: [{ id: 'off' }, { id: 'xhigh' }] } }, 'xhigh'), 'xhigh')
  assert.equal(selectPredictEffort(model, ''), undefined)
  assert.equal(selectPredictEffort({ reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }, 'off'), 'low')
  assert.equal(selectPredictEffort({}, 'off'), undefined)
})

test('classifyFailure maps provider and transport failures to UI codes', () => {
  assert.equal(classifyFailure({ status: 429, code: 'RATE_LIMIT', message: 'too many requests' }), 'rate-limit')
  assert.equal(classifyFailure({ status: 401, code: 'UNAUTHORIZED', message: 'bad key' }), 'unauthorized')
  assert.equal(classifyFailure({ code: 'ECONNREFUSED', message: 'fetch failed' }), 'network')
  assert.equal(classifyFailure({ code: 'TIMEOUT', message: 'timed out' }), 'timeout')
  assert.equal(classifyFailure({ code: 'CONTEXT_LENGTH', message: 'maximum context length exceeded' }), 'too-long')
  assert.equal(classifyFailure({ status: 503, message: 'service unavailable' }), 'server')
  assert.equal(classifyFailure({ message: 'upstream returned 502' }), 'server')
  assert.equal(classifyFailure({ code: 'WHATEVER', message: 'request id 1500 not found' }), 'default')
  assert.equal(classifyFailure({ code: 'WHATEVER', message: 'odd' }), 'default')
})

test('resolveRoute prefers the configured pair, then the Session, then the default', () => {
  const session = { requestHeader: () => ({ config: { provider: 'session-p', model: 'session-m' } }) }
  const ctx = {
    sessions: { get: () => session },
    get: () => ({ currentSelection: () => ({ provider: 'default-p', model: 'default-m' }) }),
  }
  assert.deepEqual(
    resolveRoute(ctx, session.requestHeader().config, { provider: 'config-p', model: 'config-m' }),
    { provider: 'config-p', model: 'config-m' },
  )
  assert.deepEqual(
    resolveRoute(ctx, session.requestHeader().config, { provider: '', model: '' }),
    { provider: 'session-p', model: 'session-m' },
  )
  assert.deepEqual(
    resolveRoute({ sessions: { get: () => undefined }, get: ctx.get }, undefined, { provider: '', model: '' }),
    { provider: 'default-p', model: 'default-m' },
  )
  assert.equal(
    resolveRoute({ sessions: { get: () => undefined }, get: () => undefined }, undefined, { provider: '', model: '' }),
    undefined,
  )
})
