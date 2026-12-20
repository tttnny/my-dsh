import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { createRequire, registerHooks } from 'node:module';
import { dirname } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import OfficialTranslator from '@deepseek-ai/dsh-experimental-translator';
import { buildSessionHeader } from '@deepseek-ai/dsh-session';
import { SessionStore } from '@deepseek-ai/dsh-session-store';
import { TYPERT } from '../lib/translation-typert.js';
import * as nativePlus from '../lib/index.js';
import { TranslationKey } from '../src/client/conversation/translation-key.ts';
import { translationScope } from '../src/client/conversation/translation-scope.ts';
import { probeFailure, translationFailureMessage } from '../src/client/conversation/translation-failure.ts';
import { translateOpenAI } from '../src/openai-translation.ts';
import { OPENAI_BASE_URL_PATTERN, openAIEndpoint } from '../src/openai-endpoint.ts';

const writes = [];
const scopeFor = (revision, value, user) => ({
  getSnapshot: () => ({ status: 'ready', writable: true, revision, value, user, base: value }),
  async mutate(ops, expected) { writes.push([expected, ops]); return true; },
});
const inherited = translationScope(scopeFor(1, { provider: '' }, {}), scopeFor(2, { provider: 'google' }, {})).getSnapshot();
assert.equal(inherited.value.provider, 'google');
assert.equal(inherited.base.provider, 'google');
assert.equal(Object.hasOwn(inherited.user, 'provider'), false);
const combined = translationScope(
  scopeFor(3, { provider: 'openai-chat', targetLanguage: 'fr' }, { targetLanguage: 'fr' }),
  scopeFor(7, { provider: 'bing', targetLanguage: 'auto' }, {}),
);
const snapshot = combined.getSnapshot();
assert.deepEqual(snapshot.value, { provider: 'openai-chat', targetLanguage: 'auto' });
assert.equal(Object.hasOwn(snapshot.user, 'targetLanguage'), false);
assert.equal(openAIEndpoint('https://api.example.com/v1'), 'https://api.example.com/v1/chat/completions');
assert.equal(openAIEndpoint('https://api.example.com/v1/'), 'https://api.example.com/v1/chat/completions');
assert.equal(openAIEndpoint('https://api.example.com/v1/chat/completions'), 'https://api.example.com/v1/chat/completions');
assert.equal(openAIEndpoint('https://api.example.com/v1/chat/completions/'), 'https://api.example.com/v1/chat/completions');
assert.equal(openAIEndpoint('http://example.com/v1'), 'http://example.com/v1/chat/completions');
assert.equal(openAIEndpoint('http://192.168.1.10:18081/v1'), 'http://192.168.1.10:18081/v1/chat/completions');
assert.equal(openAIEndpoint('http://127.0.0.1:8080/v1'), 'http://127.0.0.1:8080/v1/chat/completions');
assert.equal(openAIEndpoint('http://localhost:8080/v1'), 'http://localhost:8080/v1/chat/completions');
assert.equal(openAIEndpoint('http://[::1]:8080/v1'), 'http://[::1]:8080/v1/chat/completions');
assert.equal(openAIEndpoint('ftp://example.com/v1'), undefined);
assert.equal(openAIEndpoint('http://user:pass@example.com/v1'), undefined);
assert.equal(openAIEndpoint('http://example.com/v1?x=1'), undefined);
assert.equal(openAIEndpoint('https://api.example.com/v1?x=1'), undefined);
assert.equal(OPENAI_BASE_URL_PATTERN.test('http://example.com/v1'), true);
assert.equal(OPENAI_BASE_URL_PATTERN.test('http://192.168.1.10:18081/v1'), true);
assert.equal(OPENAI_BASE_URL_PATTERN.test('https://api.example.com/v1'), true);
assert.equal(OPENAI_BASE_URL_PATTERN.test(''), true);
assert.equal(OPENAI_BASE_URL_PATTERN.test('ftp://example.com/v1'), false);
assert.equal(OPENAI_BASE_URL_PATTERN.test('http://user:pass@example.com/v1'), false);
assert.equal(OPENAI_BASE_URL_PATTERN.test('http://example.com/v1?x=1'), false);

const t = (key, params) => key + (params?.status === undefined ? '' : ':' + params.status);
assert.equal(translationFailureMessage(t, undefined), 'translation.failed');
assert.equal(translationFailureMessage(t, { reason: 'http', status: 401 }), 'translation.failedHttp:401');
assert.equal(translationFailureMessage(t, { reason: 'timeout' }), 'translation.failedTimeout');
assert.equal(translationFailureMessage(t, { reason: 'network' }), 'translation.failedNetwork');
assert.equal(translationFailureMessage(t, { reason: 'too-large' }), 'translation.failedTooLarge');
assert.equal(translationFailureMessage(t, { reason: 'invalid-json' }), 'translation.failedInvalidJson');
assert.equal(translationFailureMessage(t, { reason: 'incomplete', finishReason: 'length' }), 'translation.failedIncompleteLength');
assert.equal(translationFailureMessage(t, { reason: 'incomplete' }), 'translation.failedIncomplete');
assert.equal(translationFailureMessage(t, { reason: 'not-configured' }), 'translation.failedNotConfigured');
assert.equal(translationFailureMessage(t, { reason: 'invalid-response' }), 'translation.failed');
assert.deepEqual(probeFailure({ ok: false, error: { details: { reason: 'http', status: 503 } } }, undefined), { reason: 'http', status: 503 });
assert.deepEqual(probeFailure({ ok: false }, undefined), undefined);
assert.deepEqual(probeFailure(undefined, Object.assign(new Error('timed out'), { name: 'TimeoutError' })), { reason: 'timeout' });
assert.equal(probeFailure(undefined, new Error('cannot get property without inject')), undefined);
assert.deepEqual(probeFailure(undefined, { details: { reason: 'network' } }), { reason: 'network' });
const languageOp = { op: 'set', path: ['targetLanguage'], value: 'ja' };
const modelOp = { op: 'set', path: ['openAIModel'], value: 'test' };
assert.equal(await combined.mutate([languageOp, modelOp], snapshot.revision), true);
assert.deepEqual(writes, [[7, [languageOp]], [3, [modelOp]]]);
assert.equal(await combined.mutate([languageOp], snapshot.revision + 1), false);
assert.equal(writes.length, 2);

const root = new Context();
const settings = ['BASE_URL', 'MODEL', 'API_KEY'].map((key) => `NATIVE_PLUS_TRANSLATION_OPENAI_${key}`);
const original = settings.map((key) => process.env[key]);
const originalFetch = globalThis.fetch;
let calls = 0;
let payload = { choices: [{ message: { content: '译文' }, finish_reason: 'stop' }] };
let fiber;
let officialFiber;
let detachSession;
let storeFiber;
let controllerFiber;
let settingsFiber;
try {
  for (const key of settings) delete process.env[key];
  const require = createRequire(import.meta.url);
  const { createVolatile, updateVolatile } = createRequire(require.resolve('@deepseek-ai/cordis/package.json'))('@deepseek-ai/cosmokit');
  const translatorUrl = new URL('../lib/translator/index.js', import.meta.url).href;
  const hook = registerHooks({
    resolve(specifier, context, nextResolve) {
      const result = nextResolve(specifier, context);
      return specifier === '@deepseek-ai/dsh-session-store' && context.parentURL === translatorUrl
        ? { ...result, url: `${result.url}?translation-test-alt-module` } : result;
    },
  });
  let Translator;
  try {
    ({ default: Translator } = await import(translatorUrl));
  } finally {
    hook.deregister();
  }
  const { default: Controller } = await import('../lib/cot-translation/index.js');
  root.provide('settings', { configure() { return () => {}; } });
  root.provide('typert', {});
  root.provide('sessionController', {});
  for (const enabled of [true, false]) {
    settingsFiber = root.plugin(nativePlus, { thirdPartyTranslation: enabled });
    fiber = root.plugin(Translator);
    controllerFiber = root.plugin(Controller);
    await Promise.all([settingsFiber, fiber, controllerFiber]);
    assert.deepEqual([fiber.state, controllerFiber.state], [settingsFiber.state, settingsFiber.state]);
    assert.equal(root.get('nativePlusCotTranslation'), undefined);
    await controllerFiber.dispose();
    await fiber.dispose();
    await settingsFiber.dispose();
  }
  officialFiber = root.plugin(OfficialTranslator);
  await officialFiber;
  fiber = root.plugin(Translator);
  settingsFiber = root.plugin(nativePlus, { thirdPartyTranslation: false });
  await settingsFiber;
  assert.equal(Boolean(root.get('nativePlusTranslator')), false, 'the translator must wait while the setting is off');
  const setTranslation = (enabled) => {
    updateVolatile(settingsFiber.effectiveConfig.thirdPartyTranslation, createVolatile(enabled));
    settingsFiber.ctx.emit('loader/volatile-update', [['thirdPartyTranslation']]);
  };
  setTranslation(true);
  await fiber;
  assert.ok(root.translator instanceof OfficialTranslator);
  const translator = root.nativePlusTranslator;
  assert.ok(translator);
  assert.deepEqual(await translator.availableProviders(), ['bing', 'google']);
  const request = { provider: 'openai-chat', text: 'Sample', targetLanguage: 'zh-CN' };
  await assert.rejects(translator.translate(translator.resolve(request)), /not configured/);
  let officialLanguage = 'ja';
  const removeOfficialController = root.provide('cotTranslation', {
    async limits() { return { maxTextChars: 3400, preferences: { provider: 'google', targetLanguage: officialLanguage }, availableProviders: ['bing', 'google'] }; },
  });
  controllerFiber = root.plugin(Controller);
  await controllerFiber;
  assert.deepEqual(await root.nativePlusCotTranslation.limits(new AbortController().signal), {
    maxTextChars: 3400, preferences: { provider: 'google', targetLanguage: 'ja' }, availableProviders: ['bing', 'google'],
  });
  await controllerFiber.dispose();
  controllerFiber = root.plugin(Controller, {
    provider: 'openai-chat', openAIBaseUrl: 'https://example.test/gateway/v1', openAIModel: 'test-model',
  });
  await controllerFiber;
  assert.ok((await root.nativePlusCotTranslation.limits(new AbortController().signal)).availableProviders.includes('openai-chat'));
  const probe = { ...request, probe: true, sessionId: 'ignored' };
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://example.test/gateway/v1/chat/completions');
    const body = JSON.parse(init.body);
    assert.equal(body.model, 'test-model');
    assert.equal(body.messages[1].content, 'Hello');
    return Response.json({ choices: [{ message: { content: '你好' } }] });
  };
  assert.equal(await root.nativePlusCotTranslation.translate(probe, new AbortController().signal), 'ok');
  globalThis.fetch = async () => Response.json({ choices: [] });
  await assert.rejects(root.nativePlusCotTranslation.translate(probe, new AbortController().signal), (error) => {
    assert.equal(error.code, 'cotTranslation/failed');
    assert.equal(error.message, 'Translation failed');
    assert.deepEqual(error.details, { reason: 'incomplete' });
    return true;
  });
  globalThis.fetch = async () => new Response('unauthorised response body', { status: 401 });
  await assert.rejects(root.nativePlusCotTranslation.translate(probe, new AbortController().signal), (error) => {
    assert.equal(error.code, 'cotTranslation/failed');
    assert.equal(error.message, 'Translation failed');
    assert.deepEqual(error.details, { reason: 'http', status: 401 });
    assert.equal(error.message.includes('unauthorised'), false);
    return true;
  });
  await controllerFiber.dispose();
  controllerFiber = undefined;

  process.env[settings[0]] = 'https://example.test/gateway/v1/';
  process.env[settings[1]] = 'test-model';
  process.env[settings[2]] = 'test-key';
  assert.ok((await translator.availableProviders()).includes('openai-chat'));
  assert.equal(Controller.Config({ provider: 'openai-chat' }).provider.get(), 'openai-chat');
  assert.throws(() => Controller.Config({ openAIBaseUrl: 'not a URL' }), /openAIBaseUrl/);
  controllerFiber = root.plugin(Controller, { provider: 'openai-chat', targetLanguage: 'zh-CN' });
  await controllerFiber;
  const signal = new AbortController().signal;
  assert.equal((await root.nativePlusCotTranslation.limits(signal)).preferences.targetLanguage, 'ja');
  await assert.rejects(root.nativePlusCotTranslation.translate(request, signal), /Translation failed/);
  officialLanguage = 'auto';
  assert.equal((await root.nativePlusCotTranslation.limits(signal)).preferences.targetLanguage, 'auto');
  officialLanguage = 'zh-CN';
  const { preferences } = await root.nativePlusCotTranslation.limits(signal);
  assert.equal(typeof preferences.configRevision, 'string');
  await assert.rejects(root.nativePlusCotTranslation.translate({ ...request, configRevision: 'stale' }, signal), /Translation failed/);
  assert.equal(TYPERT.package, '@lynn123411/dsh-cot-translation');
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
  await assert.rejects(translator.translate(spec, undefined, { baseUrl: 'https://other.test/v1' }), /not configured/);
  assert.equal(calls, 0);
  const base = 'https://example.test/gateway/v1/';
  let acceptedBase = base;
  const keys = new Map();
  const credentials = {
    async describe([ref]) { return { ok: true, value: { [ref]: { configured: keys.has(ref), writable: true } } }; },
    async set(ref, value) { keys.set(ref, value); return { ok: true }; },
    async unset(ref) { keys.delete(ref); return { ok: true }; },
    async resolve(ref) { return keys.has(ref) ? { value: keys.get(ref) } : undefined; },
  };
  root.provide('credentials', credentials);
  const resolveKey = credentials.resolve;
  credentials.resolve = async () => { throw new Error('Credential store unavailable'); };
  assert.deepEqual((await root.nativePlusCotTranslation.limits(signal)).availableProviders, ['bing', 'google']);
  credentials.resolve = resolveKey;
  const key = new TranslationKey(credentials, () => acceptedBase);
  const drafts = new Map();
  const actions = key.actions({
    field: () => ({ text: base }),
    actions: () => ({ edit: (field, value) => drafts.set(field, value) }),
  });
  const [saveKey, removeKey] = key.specs();
  actions.edit('openAIKey', 'stored-key');
  acceptedBase = 'https://other.test/v1';
  assert.equal(await saveKey.write('stored-key'), false);
  assert.equal(keys.size, 0);
  actions.edit('openAIBaseUrl', acceptedBase);
  assert.equal(drafts.get('openAIKey'), '');
  acceptedBase = base;
  actions.edit('openAIKey', 'stored-key');
  assert.equal(await saveKey.write('stored-key'), true);
  assert.equal((await key.describe(base.slice(0, -1))).configured, true);
  assert.equal((await key.describe('https://other.test/v1')).configured, false);
  assert.equal(JSON.stringify(await root.nativePlusCotTranslation.limits(signal)).includes('stored-key'), false);
  const originalMock = globalThis.fetch;
  let expectedKey = 'stored-key';
  globalThis.fetch = async (_url, init) => {
    assert.equal(init.headers.Authorization, `Bearer ${expectedKey}`);
    return Response.json(payload);
  };
  assert.equal(await root.nativePlusCotTranslation.translate(request, signal), '译文');
  expectedKey = 'replacement';
  actions.edit('openAIKey', expectedKey);
  assert.equal(await saveKey.write(expectedKey), true);
  assert.equal(await root.nativePlusCotTranslation.translate(request, signal), '译文');
  await assert.rejects(translator.translate(spec, undefined, { baseUrl: 'https://other.test/v1' }), /not configured/);
  actions.edit('removeOpenAIKey', 'remove');
  assert.equal(await removeKey.write('remove'), true);
  assert.equal(keys.size, 0);
  globalThis.fetch = originalMock;
  assert.equal(await translator.translate(spec), '译文');
  payload = { choices: [{ message: { content: 'partial' }, finish_reason: 'length' }] };
  await assert.rejects(translator.translate(spec), (error) => {
    assert.match(error.message, /OpenAI Chat translation request failed/);
    assert.deepEqual(error.failure, { reason: 'incomplete', finishReason: 'length' });
    return true;
  });
  const abort = new AbortController();
  const reason = new Error('caller cancelled');
  abort.abort(reason);
  await assert.rejects(translator.translate(spec, abort.signal), (error) => error === reason);
  assert.equal(calls, 2);
  const config = { endpoint: 'https://example.test/gateway/v1/chat/completions', model: 'test-model', apiKey: 'secret-key' };
  const directInput = { text: 'Sample', sourceLanguage: 'auto', targetLanguage: 'zh-CN' };
  const call = (timeoutMs = 1000, maxResponseBytes = 100000) =>
    translateOpenAI(directInput, config, new AbortController().signal, timeoutMs, maxResponseBytes);
  await assert.rejects(translateOpenAI(directInput, undefined, new AbortController().signal, 1000, 1000), (error) => {
    assert.deepEqual(error.failure, { reason: 'not-configured' });
    assert.match(error.message, /not configured/);
    return true;
  });
  await assert.rejects(translateOpenAI({ ...directInput, targetLanguage: 'bad language' }, config, new AbortController().signal, 1000, 1000), (error) => {
    assert.deepEqual(error.failure, { reason: 'invalid-language' });
    return true;
  });
  globalThis.fetch = async () => new Response('unauthorised response body', { status: 401 });
  await assert.rejects(call(), (error) => {
    assert.deepEqual(error.failure, { reason: 'http', status: 401 });
    assert.equal(error.message.includes('secret-key'), false);
    assert.equal(error.message.includes('unauthorised'), false);
    return true;
  });
  globalThis.fetch = async () => { throw new TypeError('network down'); };
  await assert.rejects(call(), (error) => {
    assert.deepEqual(error.failure, { reason: 'network' });
    return true;
  });
  globalThis.fetch = async (_url, init) => {
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 200);
      init.signal.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    init.signal.throwIfAborted();
  };
  await assert.rejects(call(20), (error) => {
    assert.deepEqual(error.failure, { reason: 'timeout' });
    return true;
  });
  globalThis.fetch = async () => Response.json({ choices: [{ message: { content: 'x'.repeat(100) }, finish_reason: 'stop' }] });
  await assert.rejects(call(1000, 16), (error) => {
    assert.deepEqual(error.failure, { reason: 'too-large' });
    return true;
  });
  globalThis.fetch = async () => new Response('not json');
  await assert.rejects(call(), (error) => {
    assert.deepEqual(error.failure, { reason: 'invalid-json' });
    return true;
  });
  globalThis.fetch = async () => new Response(null, { status: 204 });
  await assert.rejects(call(), (error) => {
    assert.deepEqual(error.failure, { reason: 'invalid-response' });
    return true;
  });
  globalThis.fetch = originalMock;

  const sessionId = 'translation-regression';
  const events = [];
  const stored = [];
  storeFiber = root.plugin(SessionStore);
  await storeFiber;
  root.provide('pluginPackages', { resolution: { entries: [{
    name: '@deepseek-ai/dsh-session-store', scope: 'installation',
    packageDir: dirname(require.resolve('@deepseek-ai/dsh-session-store/package.json')),
  }] } });
  root.provide('sessionPersistence', {
    identity: {},
    async stat() { return {}; },
    async open() {
      return { async read(start, count) { return { events: stored.slice(start, count === undefined ? undefined : start + count) }; }, async [Symbol.asyncDispose]() {} };
    },
  });
  const data = {
    header: buildSessionHeader(sessionId), inheritedEventCount: 0, isEmpty: true,
    snapshotEvents: () => [...events], append: batch => events.push(...batch),
  };
  root.on('session/flush', () => { stored.splice(0, stored.length, ...events); });
  const session = root.sessions.prepare(data, { mode: 'create' });
  detachSession = root.sessions.enter(session);
  root.sessions.announce(session);
  const sessionRequest = { ...request, sessionId, configRevision: preferences.configRevision };
  payload = { choices: [{ message: { content: '会话译文' }, finish_reason: 'stop' }] };
  assert.equal(await root.nativePlusCotTranslation.translate(sessionRequest, signal), '会话译文');
  assert.deepEqual(stored.map(event => event.type), ['plugin:translator/request', 'plugin:translator/result']);
  assert.equal(await root.nativePlusCotTranslation.translate(sessionRequest, signal), '会话译文');
  assert.equal(calls, 3);
  const controller = root.nativePlusCotTranslation;
  const started = Promise.withResolvers();
  const mockProvider = globalThis.fetch;
  globalThis.fetch = async (_url, { signal: pendingSignal }) => {
    started.resolve();
    return await new Promise((_resolve, reject) => {
      pendingSignal.addEventListener('abort', () => reject(pendingSignal.reason), { once: true });
    });
  };
  const uncachedRequest = { ...sessionRequest, text: 'New reasoning fragment' };
  const inFlight = controller.translate(uncachedRequest, signal);
  const cancelled = assert.rejects(inFlight, /Third-party translation disabled/);
  await Promise.race([started.promise, inFlight.then(() => { throw new Error('Expected the provider request to remain pending'); })]);
  setTranslation(false);
  await cancelled;
  await setImmediate();
  globalThis.fetch = mockProvider;
  assert.equal(root.get('nativePlusTranslator'), undefined);
  assert.equal(root.get('nativePlusCotTranslation'), undefined);
  assert.ok(root.translator instanceof OfficialTranslator);
  assert.equal((await root.cotTranslation.limits(signal)).preferences.provider, 'google');
  await assert.rejects(controller.translate(uncachedRequest, signal), /Third-party translation disabled/);
  setTranslation(true);
  await setImmediate();
  assert.equal((await root.nativePlusCotTranslation.limits(signal)).preferences.provider, 'openai-chat');
  await controllerFiber.dispose();
  controllerFiber = root.plugin(Controller, {
    provider: 'openai-chat', openAIBaseUrl: 'https://other.test/v1', openAIModel: 'test-model',
  });
  await controllerFiber;
  const unavailable = await root.nativePlusCotTranslation.limits(signal);
  assert.ok(!unavailable.availableProviders.includes('openai-chat'));
  assert.notEqual(unavailable.preferences.configRevision, preferences.configRevision);
  await removeOfficialController();
  assert.equal(root.get('nativePlusCotTranslation'), undefined);
  assert.equal(controllerFiber.state, settingsFiber.state);
  const restore = root.provide('cotTranslation', {
    async limits() { return { maxTextChars: 3400, preferences: { provider: 'bing', targetLanguage: 'auto' }, availableProviders: ['bing'] }; },
  });
  await setImmediate();
  assert.equal((await root.nativePlusCotTranslation.limits(signal)).preferences.provider, 'openai-chat');
  await restore();
} finally {
  globalThis.fetch = originalFetch;
  for (const [index, key] of settings.entries()) {
    if (original[index] === undefined) delete process.env[key];
    else process.env[key] = original[index];
  }
  await controllerFiber?.dispose();
  detachSession?.();
  await storeFiber?.dispose();
  await fiber?.dispose();
  await settingsFiber?.dispose();
  await officialFiber?.dispose();
}
console.log('translation: PASS');
