import assert from 'node:assert/strict';
import { Context } from '@deepseek-ai/cordis';
import OfficialTranslator from '@deepseek-ai/dsh-experimental-translator';
import Translator from '../lib/translator/index.js';
import Controller from '../lib/cot-translation/index.js';
import { TYPERT } from '../lib/translation-typert.js';

const root = new Context();
const settings = ['BASE_URL', 'MODEL', 'API_KEY'].map((key) => `NATIVE_PLUS_TRANSLATION_OPENAI_${key}`);
const original = settings.map((key) => process.env[key]);
const originalFetch = globalThis.fetch;
let calls = 0;
let payload = { choices: [{ message: { content: '译文' }, finish_reason: 'stop' }] };
let fiber;
let officialFiber;
try {
  for (const key of settings) delete process.env[key];
  officialFiber = root.plugin(OfficialTranslator);
  await officialFiber;
  fiber = root.plugin(Translator);
  await fiber;
  assert.ok(root.translator instanceof OfficialTranslator);
  const translator = root.nativePlusTranslator;
  assert.ok(translator instanceof Translator);
  assert.deepEqual(await translator.availableProviders(), ['bing', 'google']);
  const request = { provider: 'openai-chat', text: 'Sample', targetLanguage: 'zh-CN' };
  await assert.rejects(translator.translate(translator.resolve(request)), /not configured/);

  process.env[settings[0]] = 'https://example.test/gateway/v1/';
  process.env[settings[1]] = 'test-model';
  process.env[settings[2]] = 'test-key';
  assert.ok((await translator.availableProviders()).includes('openai-chat'));
  assert.equal(Controller.Config({ provider: 'openai-chat' }).provider.get(), 'openai-chat');
  assert.equal(TYPERT.package, '@lynn123411/dsh-native-plus');
  assert.ok(TYPERT.model.services.some((service) => service.key === 'nativePlusCotTranslation'));

  globalThis.fetch = async (url, init) => {
    calls += 1;
    assert.equal(url, 'https://example.test/gateway/v1/chat/completions');
    assert.equal(init.method, 'POST');
    assert.equal(init.redirect, 'error');
    assert.equal(init.headers.Authorization, 'Bearer test-key');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'test-model');
    assert.equal(body.stream, false);
    assert.match(body.messages[0].content, /to zh-CN/);
    assert.deepEqual(body.messages[1], { role: 'user', content: 'Sample' });
    return Response.json(payload);
  };
  const spec = translator.resolve(request);
  assert.equal(await translator.translate(spec), '译文');
  payload = { choices: [{ message: { content: 'partial' }, finish_reason: 'length' }] };
  await assert.rejects(translator.translate(spec), /OpenAI Chat translation request failed/);
  const abort = new AbortController();
  const reason = new Error('caller cancelled');
  abort.abort(reason);
  await assert.rejects(translator.translate(spec, abort.signal), (error) => error === reason);
  assert.equal(calls, 2);
} finally {
  globalThis.fetch = originalFetch;
  for (const [index, key] of settings.entries()) {
    if (original[index] === undefined) delete process.env[key];
    else process.env[key] = original[index];
  }
  await fiber?.dispose();
  await officialFiber?.dispose();
}
console.log('translation: PASS');
