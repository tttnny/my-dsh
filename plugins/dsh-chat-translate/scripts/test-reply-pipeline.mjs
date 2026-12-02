import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

const TMP_ROOT = path.join(import.meta.dirname, '..', '..', '..', 'tmp');
await fs.mkdir(TMP_ROOT, { recursive: true });
const TMP_HOME = await fs.mkdtemp(path.join(TMP_ROOT, 'reply-'));
process.env.DSH_HOME = TMP_HOME;
process.on('exit', () => rmSync(TMP_HOME, { recursive: true, force: true }));

import { TranslationDispatcher } from '../src/server/dispatcher.ts';
import { ConfigManager } from '../src/server/config.ts';
import { LruDiskCache } from '../src/server/cache.ts';
import { CredentialsReader } from '../src/server/credentials.ts';
import { createFetchRoutes, REPLY_ROUTE_PATH } from '../src/server/router.ts';
import {
  OpenAiCompatibleAdapter,
  buildRequestPrefix,
  buildUserMessage,
} from '../src/server/adapters/openai.ts';
import { DEFAULT_PROMPT, PARAGRAPH_KEEP_CLAUSE } from '../src/prompt.ts';
import { cacheGeneration, PROMPT_REVISION } from '../src/server/prompt-revision.ts';
import { SAMPLING_TEMPERATURE, SAMPLING_TOP_P } from '../src/server/sampling.ts';
import {
  buildBatchPayload,
  createBatchFormat,
  estimateTokens,
  packPieces,
  splitBatchTranslation,
  splitOversizedBlock,
} from '../src/server/pipeline/blocks.ts';
import { linkCountsMatch } from '../src/server/pipeline/segments.ts';
import { createFakeSettingsEntry, createFakeCredentials, echoMarkers } from './test-helpers.mjs';

let passed = 0;
let total = 0;

async function test(name, fn) {
  total++;
  try {
    await fn();
    console.log('  PASS ' + name);
    passed++;
  } catch (err) {
    console.error('  FAIL ' + name + ':', err.message);
    throw err;
  }
}

function makeDispatcher(initial = {}) {
  const source = createFakeSettingsEntry({
    enabled: true,
    baseUrl: 'http://127.0.0.1:9/v1',
    model: 'test-model',
    ...initial,
  });
  const config = new ConfigManager(source, new CredentialsReader(createFakeCredentials('test-key')));
  const cache = new LruDiskCache(100, 'reply-cache-test.json');
  cache.cache.clear();
  const dispatcher = new TranslationDispatcher(config, cache);
  return { config, source, dispatcher, cache };
}

function useFakeAdapter(dispatcher, translate) {
  dispatcher.adapters.set('openai', {
    id: 'openai',
    name: 'Fake OpenAI',
    isAvailable: () => true,
    translate,
  });
}

function manyBlocks() {
  return Array.from({ length: 4 }, (_, index) => 'word '.repeat(720).trim() + ' #' + index);
}

console.log('=== dsh-chat-translate 正文翻译回归 ===');
await test('estimateTokens 保守估算：汉字一字一 token，其余三字符一 token', () => {
  assert.equal(estimateTokens('中文'), 2);
  assert.equal(estimateTokens('abcdef'), 2);
  assert.equal(estimateTokens('abc'), 1);
  assert.equal(estimateTokens(''), 0);
});

await test('超限块按空行切分且拼回等于原文', () => {
  const paragraph = 'word '.repeat(200).trim();
  const text = [paragraph, paragraph, paragraph].join('\n\n');
  const parts = splitOversizedBlock(text, 100);
  assert.ok(parts.length > 1, '必须真的切开');
  assert.equal(parts.join(''), text, '切分不得丢字符');
  for (const part of parts) assert.ok(estimateTokens(part) <= 100, '每段都不得超过上限');
});

await test('没有自然边界的超限块按字符硬切且拼回等于原文', () => {
  const text = 'a'.repeat(500);
  const parts = splitOversizedBlock(text, 20);
  assert.ok(parts.length > 1);
  assert.equal(parts.join(''), text);
  for (const part of parts) assert.ok(estimateTokens(part) <= 20);
});

await test('打包把相邻片段合到上限以内，且不重排、不丢段', () => {
  const pieces = [{ text: 'a'.repeat(60) }, { text: 'b'.repeat(60) }, { text: 'c'.repeat(60) }];
  const batches = packPieces(pieces, 30);
  assert.equal(batches.length, 3);
  assert.deepEqual(batches.flat().map((piece) => piece.text[0]), ['a', 'b', 'c']);
  assert.equal(packPieces([{ text: 'a'.repeat(60) }, { text: 'b'.repeat(60) }], 40).length, 1);
  assert.equal(packPieces([{ text: 'a'.repeat(60) }], 40).length, 1);
  assert.equal(packPieces([], 40).length, 0);
});

await test('打包标记负载与切回互为逆运算', () => {
  const format = createBatchFormat();
  const pieces = ['第一段原文。', 'second paragraph', 'third one'];
  const payload = buildBatchPayload(pieces, format);
  assert.ok(payload.startsWith(format.token(0)));
  const echoed = pieces.map((text, index) => format.token(index) + '\n译' + index + ':' + text).join('\n\n');
  assert.deepEqual(
    splitBatchTranslation(echoed, format, pieces.length),
    pieces.map((text, index) => '译' + index + ':' + text)
  );
});

await test('打包标记被弄乱时整批作废', () => {
  const format = createBatchFormat();
  const good = format.token(0) + '\nA\n\n' + format.token(1) + '\nB';
  assert.deepEqual(splitBatchTranslation(good, format, 2), ['A', 'B']);
  assert.equal(splitBatchTranslation(good, format, 3), null, '标记数不足');
  assert.equal(splitBatchTranslation(format.token(0) + '\nA', format, 2), null, '少一个标记');
  assert.equal(
    splitBatchTranslation(format.token(1) + '\nA\n\n' + format.token(0) + '\nB', format, 2),
    null,
    '次序错乱'
  );
  assert.equal(
    splitBatchTranslation(format.token(0) + '\nA\n\n' + format.token(0) + '\nB', format, 2),
    null,
    '序号重复'
  );
  assert.equal(
    splitBatchTranslation(good, { ...format, id: 'zzzz' }, 2),
    null,
    '别的批次的标记'
  );
  assert.equal(splitBatchTranslation(format.token(0) + '\nA\n\n' + format.token(1) + '\n', format, 2), null, '空段');
});

await test('总开关关闭时原样返回且不发请求', async () => {
  const { dispatcher, source } = makeDispatcher();
  await source.update({ enabled: false });
  let calls = 0;
  useFakeAdapter(dispatcher, async (text) => {
    calls++;
    return text;
  });
  const results = await dispatcher.translateReplyBlocks(['一段正文']);
  assert.equal(calls, 0);
  assert.equal(results[0].translated, '一段正文');
  assert.equal(results[0].ok, false);
  assert.equal(results[0].detail, undefined, '开关关闭不发请求，也说不出细节');
});

await test('AI 未配置：不发请求、保留原文，但如实报出「设置没配好」这一类', async () => {
  const { dispatcher } = makeDispatcher();
  const results = await dispatcher.translateReplyBlocks(['一段正文']);
  assert.equal(results[0].ok, false);
  assert.equal(results[0].translated, '一段正文');
  assert.equal(
    results[0].reason,
    'not-configured',
    '设置问题与通道伤分开报：客户端据此换文案（去哪儿改，而不是点重试）'
  );
  assert.match(results[0].detail ?? '', /not configured/, '说清缺的是什么');
});

await test('设置问题逐块如实回报：同一批每一块都带类别与同一句原因', async () => {
  const { dispatcher } = makeDispatcher();
  const results = await dispatcher.translateReplyBlocks(['第一块', '第二块']);
  assert.equal(results.length, 2);
  for (const result of results) {
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'not-configured');
    assert.ok((result.detail ?? '').length > 0);
  }
});

await test('正文只有 openai 一条通道：别的适配器不参与', async () => {
  const { dispatcher } = makeDispatcher();
  let otherCalls = 0;
  dispatcher.adapters.set('other', {
    id: 'other',
    name: 'Fake other channel',
    isAvailable: () => true,
    translate: async (text) => {
      otherCalls++;
      return 'other:' + text;
    },
  });
  useFakeAdapter(dispatcher, async (text) => 'ai:' + text);
  const results = await dispatcher.translateReplyBlocks(['Hello world']);
  assert.equal(otherCalls, 0);
  assert.equal(results[0].translated, 'ai:Hello world', '新鲜译出：译文来自那唯一的通道');
});

await test('默认提示词先立两个短例，再给规则：中文原样抄写，外文才翻', async () => {
  const prompt = buildRequestPrefix('plain', 'Hello');
  const lines = prompt.split('\n').map((line) => line.trim()).filter(Boolean);
  const firstRuleAt = lines.findIndex((line) => line.includes('这段文字') || line.includes('下面这段'));
  assert.ok(firstRuleAt > 0, '规则前面必须还有东西：示例得排在最前');
  const exampleLines = lines.slice(0, firstRuleAt);
  assert.ok(
    exampleLines.some((line) => line.startsWith('输入：')) &&
      exampleLines.some((line) => line.startsWith('输出：')),
    '示例要写成「输入/输出」的对话样式'
  );
  assert.ok(
    exampleLines.filter((line) => line.startsWith('输入：')).length >= 2,
    '至少两个短例：一条外文、一条中文'
  );
  assert.ok(prompt.includes('原样抄写'), '中文说的是抄写，不是翻译');
  assert.ok(
    !prompt.includes('整理成') && !/翻译为简体中文/.test(prompt),
    '首句的动词不能是翻译或整理：那会让已通顺的中文被换一套说法'
  );
  assert.ok(!prompt.includes('一段都不要少'), '只有一段时不该出现成段保真');
});

await test('成段保真只在正文分了段时追加，且排在生效指令的末尾', async () => {
  const two = buildRequestPrefix('plain', '第一段。\n\n第二段。');
  assert.ok(two.includes(PARAGRAPH_KEEP_CLAUSE), '分了段就带上它');
  assert.ok(two.endsWith(PARAGRAPH_KEEP_CLAUSE), '它排在最后：给模型看的最后一条要求');
  assert.ok(two.startsWith(DEFAULT_PROMPT), '默认指令整段在前，不改一个字');
  assert.ok(!two.includes('一段都不要少') === false, '单独成句，看得见');
  for (const single of ['只有一段。', '第一行\n第二行', '一段。\n']) {
    assert.ok(!buildRequestPrefix('plain', single).includes(PARAGRAPH_KEEP_CLAUSE), single);
  }
  const mine = '把收到的文字改写成人话。';
  assert.equal(buildRequestPrefix('plain', '甲。\n\n乙。', mine), `${mine}\n${PARAGRAPH_KEEP_CLAUSE}`);
});

await test('正文当素材翻译：请求里只有一条 user 消息，没有 system 轮', async () => {
  const message = buildUserMessage('plain', 'Hello');
  assert.ok(message.startsWith(buildRequestPrefix('plain', 'Hello')), '指令在前');
  assert.ok(message.endsWith('\n\nHello'), '待译正文在后，空一行隔开');
  const packed = buildUserMessage('blocks', '⟪abcd0⟫\nHello');
  assert.ok(packed.indexOf('标记') < packed.indexOf('⟪abcd0⟫'), '打包约定排在待译正文之前');
});

await test('配置页写了提示词就整段以它为准，打包版在后面追加标记约定', async () => {
  const mine = '把收到的文字改写成人话，名词与路径不动。';
  assert.equal(buildRequestPrefix('plain', 'Hello', mine), mine, '单段版就是这段文字本身');
  const packed = buildRequestPrefix('blocks', '⟪abcd0⟫\nHello', mine);
  assert.ok(packed.startsWith(mine), '打包版先是我写的那段');
  assert.ok(packed.length > mine.length, '标记约定由插件追加，读者不用自己写');
  assert.ok(!packed.includes(DEFAULT_PROMPT), '默认指令不得混进来');
  assert.equal(
    buildRequestPrefix('plain', 'Hello', '   '),
    buildRequestPrefix('plain', 'Hello'),
    '空着写等于没写过'
  );
});

await test('采样参数用官方推荐的温度与 top_p', async () => {
  assert.equal(SAMPLING_TEMPERATURE, 0.7);
  assert.equal(SAMPLING_TOP_P, 0.6);
});

await test('真实请求体：一条 user 消息、官方采样参数、没有扩展参数', async () => {
  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    seen.push({ url, body: JSON.parse(init.body) });
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: '译好了' } }] }),
    };
  };
  try {
    const adapter = new OpenAiCompatibleAdapter({ getApiKey: () => 'test-key' });
    const config = { enabled: true, aiTimeoutMs: 1000, baseUrl: 'http://127.0.0.1:9/v1', model: 'm', prompt: '' };
    const out = await adapter.translate('Hello', new AbortController().signal, config, { mode: 'plain', maxTokens: 8192 });
    assert.equal(out, '译好了');
    const body = seen[0].body;
    assert.equal(body.temperature, SAMPLING_TEMPERATURE, '温度按官方推荐发');
    assert.equal(body.top_p, SAMPLING_TOP_P, 'top_p 按官方推荐发');
    assert.ok(!('top_k' in body), 'top_k 不随请求发出：严格端点会 400');
    assert.ok(!('repetition_penalty' in body), 'repetition_penalty 同理');
    assert.equal(body.max_tokens, 8192);
    assert.equal(body.messages.length, 1, '只有一条消息');
    assert.equal(body.messages[0].role, 'user', '没有 system 轮');
    assert.ok(body.messages[0].content.endsWith('Hello'), '待译正文在末尾');
  } finally {
    globalThis.fetch = original;
  }
});

await test('请求真的带上配置页写的那段提示词', async () => {
  const { dispatcher, source } = makeDispatcher();
  const seen = [];
  dispatcher.adapters.set('openai', {
    id: 'openai',
    name: 'Fake OpenAI',
    isAvailable: () => true,
    translate: async (text, signal, config, options) => {
      seen.push(config.prompt);
      return options?.mode === 'blocks' ? echoMarkers(text) : '译:' + text;
    },
  });
  const mine = 'REWRITE-AS-A-PERSON';
  await source.update({ prompt: mine });
  await dispatcher.translateReplyBlocks(['Hello']);
  assert.deepEqual(seen, [mine], '适配器读到的是配置页写的那一段');
});

await test('改提示词让旧译文作废：同一段原文会重新请求', async () => {
  const { dispatcher, source } = makeDispatcher();
  let calls = 0;
  useFakeAdapter(dispatcher, async (text) => {
    calls += 1;
    return '译:' + calls + ':' + text;
  });
  const first = await dispatcher.translateReplyBlocks(['A stable paragraph']);
  assert.equal(first[0].translated, '译:1:A stable paragraph');
  const again = await dispatcher.translateReplyBlocks(['A stable paragraph']);
  assert.equal(calls, 1, '提示词没动，命中缓存');
  assert.equal(again[0].translated, '译:1:A stable paragraph');

  await source.update({ prompt: '另一套说法' });
  const after = await dispatcher.translateReplyBlocks(['A stable paragraph']);
  assert.equal(calls, 2, '提示词换了，旧译文不得再命中');
  assert.equal(after[0].translated, '译:2:A stable paragraph');
});

await test('重掷撞上通道伤时，第一份译文照收，不退回原文', async () => {
  const { dispatcher } = makeDispatcher();
  const calls = [];
  const translated = '标题\n\n正文';
  useFakeAdapter(dispatcher, async () => {
    if (calls.length === 1) {
      calls.push('译文已返回');
      return translated;
    }
    const error = new Error(calls.length === 0 ? 'first request failed' : 'shape retry failed');
    calls.push(error.message);
    throw error;
  });
  const results = await dispatcher.translateReplyBlocks(['## Heading\n\nBody']);
  assert.deepEqual(calls, ['first request failed', '译文已返回', 'shape retry failed']);
  assert.deepEqual(results, [{ translated, ok: true }]);
});

await test('完整正文仅重排空白和软换行时一次请求成功', async () => {
  const { dispatcher } = makeDispatcher();
  const source = '先保存\n全部文件。\n\n再运行\n测试。';
  const translated = '先保存全部文件。 再运行测试。';
  let calls = 0;
  useFakeAdapter(dispatcher, async () => {
    calls++;
    return translated;
  });
  assert.deepEqual(await dispatcher.translateReplyBlocks([source]), [{ translated, ok: true }]);
  assert.equal(calls, 1);
});

await test('缺段后拆分余下两行凑齐段落数，仍要逐段核验', async () => {
  const { dispatcher, cache } = makeDispatcher();
  const source = 'First sentence.\nSecond sentence.\n\nOmitted paragraph.';
  const modes = [];
  let packed;
  useFakeAdapter(dispatcher, async (text, _signal, _config, options) => {
    modes.push(options.mode);
    if (options.mode === 'plain') return '第一句。\n\n第二句。';
    packed = text;
    const markers = [...packed.matchAll(/^⟪[a-z]{4}\d+⟫$/gm)].map((match) => match[0]);
    return `${markers[0]}\n第一句。第二句。\n\n${markers[1]}`;
  });
  const [result] = await dispatcher.translateReplyBlocks([source]);
  assert.deepEqual(modes, ['plain', 'plain', 'blocks']);
  assert.match(packed, /^⟪(?<id>[a-z]{4})0⟫\nFirst sentence\.\nSecond sentence\.\n\n⟪\k<id>1⟫\nOmitted paragraph\.$/u);
  assert.equal(result.ok, false);
  assert.equal(result.translated, source);
  assert.equal(result.reason, 'channel');
  assert.equal(cache.get(source), undefined);
});

await test('正文整段没写回来时不照收：整块保持原文，并留下可重翻的一类失败', async () => {
  const { dispatcher } = makeDispatcher();
  let calls = 0;
  const modes = [];
  useFakeAdapter(dispatcher, async (text, signal, config, options) => {
    calls++;
    modes.push(options?.mode);
    return '只有第一段回来了';
  });
  const source = '第一段\n\n第二段\n\n第三段';
  const results = await dispatcher.translateReplyBlocks([source]);
  assert.equal(calls, 3, '整批一次 + 单发重掷两次（两次都只回来一段）');
  assert.equal(results[0].ok, false, '缺段不是成功');
  assert.equal(results[0].translated, source, '整块保持原文，不出现半截中文');
  assert.equal(results[0].reason, 'channel', '救法是点 ↻ 重翻');
  assert.match(results[0].detail ?? '', /could not verify every source paragraph/, '说明没能确认每段都有译文');
  assert.deepEqual(modes, ['plain', 'plain', 'blocks'], '缺段后的重掷换打包形状');
});

await test('缺段重掷救回整段时按成功收下，不留失败标记', async () => {
  const { dispatcher } = makeDispatcher();
  let calls = 0;
  useFakeAdapter(dispatcher, async (text, signal, config, options) => {
    calls++;
    if (options?.mode === 'blocks') return echoMarkers(text);
    return '第一段而已';
  });
  const source = 'one\n\ntwo\n\nthree';
  const results = await dispatcher.translateReplyBlocks([source]);
  assert.equal(calls, 3, '首问缺段、重掷仍缺段，第三问带标记救回');
  assert.equal(results[0].ok, true, '救回来的整段不是失败');
  assert.equal(results[0].translated, '译:one\n\n译:two\n\n译:three');
  assert.equal(results[0].detail, undefined, '成功不带失败细节');
});

await test('跨语言译文合并软换行时可用逐段译文核验并采纳', async () => {
  const { dispatcher } = makeDispatcher();
  const source = 'Save all\nfiles.\n \nRun the tests.';
  useFakeAdapter(dispatcher, async (text, _signal, _config, options) => {
    if (options.mode === 'plain') return '保存所有文件。运行测试。';
    return text.replace('Save all\nfiles.', '保存所有文件。').replace('Run the tests.', '运行\n测试。');
  });
  assert.deepEqual(await dispatcher.translateReplyBlocks([source]), [
    { translated: '保存所有文件。\n \n运行\n测试。', ok: true },
  ]);
});

await test('单段请求带 max_tokens 与 plain 模式；多段打包带 blocks 模式', async () => {
  const { dispatcher } = makeDispatcher();
  const seen = [];
  useFakeAdapter(dispatcher, async (text, signal, config, options) => {
    seen.push({ text, options });
    return options?.mode === 'blocks' ? echoMarkers(text) : '译:' + text;
  });

  const short = await dispatcher.translateReplyBlocks(['Short paragraph']);
  assert.equal(seen[0].options.mode, 'plain');
  assert.equal(seen[0].options.maxTokens, 8192);
  assert.equal(short[0].translated, '译:Short paragraph');

  seen.length = 0;
  const long = await dispatcher.translateReplyBlocks(manyBlocks());
  assert.equal(seen.length, 2, '四块应打包成两个请求');
  assert.equal(seen[0].options.mode, 'blocks', '合并的那一批走 blocks 模式');
  assert.equal(seen[1].options.mode, 'plain', '落单的那一批走 plain 模式');
  assert.ok(seen.every((entry) => entry.options.maxTokens === 8192));
  assert.equal(long.length, 4);
  assert.ok(long.every((result) => result.ok));
  assert.ok(long.every((result) => result.translated.startsWith('译:word')));
});

await test('路径与 URL 原样随文往返，形状核对放行内容级翻译', async () => {
  const { dispatcher } = makeDispatcher();
  useFakeAdapter(dispatcher, async (text) => '请看 ' + text);
  const source = 'Read src/server/dispatcher.ts and https://example.com/docs now';
  const results = await dispatcher.translateReplyBlocks([source]);
  assert.equal(results[0].ok, true);
  assert.ok(results[0].translated.includes('src/server/dispatcher.ts'));
  assert.ok(results[0].translated.includes('https://example.com/docs'));
});

await test('平衡嵌套链接按原地址回填并保留已翻译的链接文字', async () => {
  const { dispatcher } = makeDispatcher();
  const source = '[Deep](https://example.com/a(b(c))) [Deeper](/a(b(c(d)))\\)) [One](/a(b)) [Simple](/docs) [Ref][id]\n\n[id]: /reference';
  const model = '[两层](https://example.net/d(e(f))) [三层](/x(y(z(w)))\\)) [一层](/c(d)) [简单](/other) [引用][id]\n\n[id]: /changed';
  const expected = '[两层](https://example.com/a(b(c))) [三层](/a(b(c(d)))\\)) [一层](/a(b)) [简单](/docs) [引用][id]\n\n[id]: /reference';
  useFakeAdapter(dispatcher, async () => model);
  assert.deepEqual(await dispatcher.translateReplyBlocks([source]), [{ translated: expected, ok: true }]);
  assert.equal(linkCountsMatch('[Deep](/a(b(c)))', '链接整个丢失'), false);
});

await test('顶层缩进代码与围栏逐字保留，列表和散文仍送译', async () => {
  const { dispatcher } = makeDispatcher();
  const code = '    const original = 1;  \r\n\r\n\tconst tabbed = 2;';
  const fence = '```js\nconst fenced = 3;\n```';
  const source = `Intro\n\n${code}\r\n\r\n- List item\nLazy continuation\n\n    List continuation\n\n${fence}\n\nOutro\n    Soft continuation`;
  const requests = [];
  useFakeAdapter(dispatcher, async (text) => {
    requests.push(text);
    return text.replace('Intro', '开头').replace('List item', '列表项').replace('Lazy continuation', '列表续行')
      .replace('List continuation', '列表续段').replace('Outro', '结尾')
      .replace('Soft continuation', '散文续行');
  });
  const results = await dispatcher.translateReplyBlocks([source]);
  assert.equal(requests.length, 1);
  assert.doesNotMatch(requests[0], /const (?:original|tabbed|fenced)/);
  assert.deepEqual(results, [{
    translated: `开头\n\n${code}\r\n\r\n- 列表项\n列表续行\n\n    列表续段\n\n${fence}\n\n结尾\n    散文续行`,
    ok: true,
  }]);
});

await test('多片段块拼回保留段间空行（头尾空白由重装配补回）', async () => {
  const { dispatcher } = makeDispatcher();
  useFakeAdapter(dispatcher, async (text, _s, _c, options) =>
    options?.mode === 'blocks' ? echoMarkers(text) : '译:' + text
  );
  const para = 'word '.repeat(1200).trim();
  const source = [para, para, para].join('\n\n');
  const results = await dispatcher.translateReplyBlocks([source]);
  assert.equal(results[0].ok, true);
  assert.equal(
    results[0].translated,
    `译:${para}\n\n${para}\n\n译:${para}`,
    '段间距一个都不能丢'
  );
});

await test('整批标记损坏时退回逐段单发', async () => {
  const { dispatcher } = makeDispatcher();
  const modes = [];
  useFakeAdapter(dispatcher, async (text, signal, config, options) => {
    modes.push(options?.mode);
    if (options?.mode === 'blocks') return '完全丢掉了标记的译文';
    return '译:' + text;
  });
  const results = await dispatcher.translateReplyBlocks(manyBlocks());
  assert.equal(modes[0], 'blocks', '第一批是多段打包');
  assert.ok(modes.length >= 2);
  assert.ok(modes.slice(1).every((mode) => mode === 'plain'), '整批失败后必须逐段单发：' + modes.join(','));
  assert.ok(results.every((result) => result.ok));
  assert.ok(results.every((result) => result.translated.startsWith('译:')));
});

await test('正常打包与打包回退都保留正文里的同形文字', async () => {
  const source = ['First ⟪aaaa0⟫\n⟪abcd0⟫', 'Second ⟪wxyz1⟫'];
  const expected = [
    { translated: '第一段 ⟪aaaa0⟫\n⟪abcd0⟫', ok: true },
    { translated: '第二段 ⟪wxyz1⟫', ok: true },
  ];
  for (const damageBatch of [false, true]) {
    const { dispatcher } = makeDispatcher();
    const modes = [];
    useFakeAdapter(dispatcher, async (text, _signal, _config, options) => {
      modes.push(options.mode);
      if (damageBatch && options.mode === 'blocks') return '打包标记丢失';
      return text.replace('First', '第一段').replace('Second', '第二段');
    });
    const random = Math.random;
    Math.random = () => 0;
    try {
      assert.deepEqual(await dispatcher.translateReplyBlocks(source), expected);
    } finally {
      Math.random = random;
    }
    assert.deepEqual(modes, damageBatch ? ['blocks', 'plain', 'plain'] : ['blocks']);
  }
});

await test('单段也失败时保留原文且不写缓存', async () => {
  const { dispatcher, cache } = makeDispatcher();
  useFakeAdapter(dispatcher, async () => {
    throw new Error('503');
  });
  const results = await dispatcher.translateReplyBlocks(['一段会失败的正文']);
  assert.equal(results[0].ok, false);
  assert.equal(results[0].translated, '一段会失败的正文');
  assert.equal(cache.get('一段会失败的正文'), undefined);
});

await test('正文译文进唯一的缓存池，命中后不再请求', async () => {
  const { dispatcher, cache } = makeDispatcher();
  let calls = 0;
  useFakeAdapter(dispatcher, async (text) => {
    calls++;
    return '译:' + text;
  });
  const first = await dispatcher.translateReplyBlocks(['A stable paragraph']);
  assert.equal(first[0].ok, true);
  assert.equal(calls, 1);
  assert.equal(cache.get('A stable paragraph'), '译:A stable paragraph');

  const second = await dispatcher.translateReplyBlocks(['A stable paragraph']);
  assert.equal(calls, 1, '第二次必须命中缓存，不再打通道');
  assert.equal(second[0].ok, true);
  assert.equal(second[0].translated, '译:A stable paragraph');
});

await test('缓存文档带提示词修订号：修订号变了旧池整池作废', async () => {
  const path = await import('node:path');
  const home = process.env.DSH_HOME;
  const file = 'rev-cache-test.json';
  const first = new LruDiskCache(50, file, 'r1');
  await first.init();
  first.set('一段正文', '更自然的中文正文');
  await first.flush();

  const same = new LruDiskCache(50, file, 'r1');
  await same.init();
  assert.equal(same.get('一段正文'), '更自然的中文正文', '同修订号必须命中');

  const bumped = new LruDiskCache(50, file, 'r2');
  await bumped.init();
  assert.equal(bumped.get('一段正文'), undefined, '换修订号后旧译文不得再命中');

  const onDisk = JSON.parse(
    await fs.readFile(path.join(home, 'dsh-chat-translate', file), 'utf-8')
  );
  assert.equal(onDisk.rev, 'r1', '文档必须登记写入它的修订号');
  assert.ok(onDisk.entries['一段正文'], '条目在 entries 之下');
});

await test('缓存世代跟着提示词与采样参数走：任一变化都换一代', async () => {
  const base = cacheGeneration();
  assert.equal(cacheGeneration({}), base, '同一份设置稳定落进同一代');
  assert.equal(cacheGeneration({ prompt: '   ', baseUrl: '', model: '' }), base, '空白等于没写过');
  assert.notEqual(cacheGeneration({ prompt: '把正文改写成人话。' }), base, '改了提示词就换一代');
  assert.notEqual(cacheGeneration({ baseUrl: 'https://another.example/v1' }), base, '换通道就换一代');
  assert.notEqual(cacheGeneration({ model: 'alternative' }), base, '换模型就换一代');
  assert.match(base, new RegExp(`^exact-text:${PROMPT_REVISION}:[a-f0-9]{12}$`));
});

await test('旧小写缓存空置后也会覆写，写盘期间的换代以最新快照为准', async () => {
  const file = 'superseded-cache-test.json';
  const dir = path.join(TMP_HOME, 'dsh-chat-translate');
  const cacheFile = path.join(dir, file);
  await fs.mkdir(dir, { recursive: true });
  const oldRev = `${PROMPT_REVISION}:0123456789ab`;
  await fs.writeFile(cacheFile, JSON.stringify({ rev: oldRev, entries: { widget: { v: '旧译文' } } }));
  const cache = new LruDiskCache(50, file);
  await cache.init();
  assert.equal(cache.get('widget'), undefined);
  await cache.flush();
  assert.deepEqual(JSON.parse(await fs.readFile(cacheFile, 'utf8')), { rev: cacheGeneration(), entries: {} });

  cache.set('Widget', '当前译文');
  const previous = cache.flush();
  await Promise.resolve();
  const revision = cacheGeneration({ model: 'new-model' });
  cache.setRevision(revision);
  cache.set('__proto__', '与原文逐字匹配');
  await Promise.all([previous, cache.flush()]);
  const saved = JSON.parse(await fs.readFile(cacheFile, 'utf8'));
  assert.equal(saved.rev, revision);
  assert.deepEqual(Object.keys(saved.entries), ['__proto__']);
  assert.equal(saved.entries.__proto__.v, '与原文逐字匹配');
});

await test('没有修订号的文档视为陌生代际，直接作废', async () => {
  const path = await import('node:path');
  const home = process.env.DSH_HOME;
  const file = 'norev-cache-test.json';
  const dir = path.join(home, 'dsh-chat-translate');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, file),
    JSON.stringify({ '一段正文': { t: Date.now(), v: '旧形态译文' } }),
    'utf-8'
  );
  const cache = new LruDiskCache(50, file, 'r1');
  await cache.init();
  assert.equal(cache.get('一段正文'), undefined, '陌生形态不得被当作现行池读取');
});

await test('大小写和首尾空白不同的原文分别送译并逐字命中', async () => {
  const { dispatcher } = makeDispatcher();
  const requested = [];
  useFakeAdapter(dispatcher, async (text) => {
    requested.push(text);
    return `译:${text}`;
  });
  const blocks = ['`Widget`', '`widget`', ' `Widget` '];
  for (const text of blocks) {
    const [result] = await dispatcher.translateReplyBlocks([text]);
    assert.equal(result.translated, text.startsWith(' ') ? ' 译:`Widget` ' : `译:${text}`);
  }
  const [reused] = await dispatcher.translateReplyBlocks([blocks[0]]);
  assert.equal(reused.translated, `译:${blocks[0]}`);
  assert.deepEqual(requested, ['`Widget`', '`widget`', '`Widget`']);
});

await test('配置 A → B → A 后迟到的旧请求不能返回旧译文或写回缓存', async () => {
  const { cache, source, dispatcher } = makeDispatcher({ prompt: '配置 A' });
  const unwatch = dispatcher.watchConfig();
  const { promise: started, resolve: signalStarted } = Promise.withResolvers();
  const { promise: release, resolve: unblock } = Promise.withResolvers();
  let calls = 0;
  useFakeAdapter(dispatcher, async (text) => {
    if (++calls === 1) {
      signalStarted();
      await release;
      return `旧译:${text}`;
    }
    return `新译:${text}`;
  });
  const text = 'Old request';
  const old = dispatcher.translateReplyBlocks([text]);
  await started;
  await source.update({ prompt: '配置 B' });
  await source.update({ prompt: '配置 A' });
  unblock();
  assert.deepEqual(await old, [{ ok: false, translated: text }]);
  assert.equal(cache.get(text), undefined);
  const [fresh] = await dispatcher.translateReplyBlocks([text]);
  assert.equal(fresh.translated, `新译:${text}`);
  unwatch();
});

await test('正文请求串行执行，同时最多一个在途', async () => {
  const { dispatcher } = makeDispatcher();
  let active = 0;
  let peak = 0;
  useFakeAdapter(dispatcher, async (text) => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, 40));
    active--;
    return '译:' + text;
  });
  await Promise.all([
    dispatcher.translateReplyBlocks(['First concurrent block']),
    dispatcher.translateReplyBlocks(['Second concurrent block']),
    dispatcher.translateReplyBlocks(['Third concurrent block']),
  ]);
  assert.equal(peak, 1, '正文请求必须串行，peak=' + peak);
});

await test('正文路由按块返回，坏请求体给 400', async () => {
  const { dispatcher } = makeDispatcher();
  useFakeAdapter(dispatcher, async (text, signal, config, options) =>
    options?.mode === 'blocks' ? echoMarkers(text) : '译:' + text
  );
  const routes = createFetchRoutes(dispatcher);
  const route = routes.find((entry) => entry.path === REPLY_ROUTE_PATH);
  assert.ok(route, '正文路由必须存在');
  assert.equal(route.requestBody, 'buffered');

  const post = (body) =>
    new Request('http://127.0.0.1' + REPLY_ROUTE_PATH, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    });

  const ok = await route.fetch(post({ blocks: ['Hello', 42, 'World'] }));
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.equal(body.ok, true);
  assert.equal(body.results.length, 2, '非字符串项必须被丢掉');
  assert.deepEqual(body.results.map((result) => result.translated), ['译:Hello', '译:World']);

  const empty = await route.fetch(post({ blocks: [] }));
  assert.deepEqual(await empty.json(), { ok: true, results: [] });

  const malformed = await route.fetch(post('{not json'));
  assert.equal(malformed.status, 400);
});

await fs.rm(TMP_HOME, { recursive: true, force: true });

console.log('');
console.log('正文回归：' + passed + '/' + total + ' 通过');
process.exit(passed === total ? 0 : 1);
