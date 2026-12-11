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
  const removeOfficialController = root.provide('cotTranslation', {
    async limits() { return { maxTextChars: 3400, preferences: { provider: 'google', targetLanguage: 'ja' }, availableProviders: ['bing', 'google'] }; },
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
  const { preferences } = await root.nativePlusCotTranslation.limits(signal);
  assert.equal(typeof preferences.configRevision, 'string');
  await assert.rejects(root.nativePlusCotTranslation.translate({ ...request, configRevision: 'stale' }, signal), /Translation failed/);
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
  await assert.rejects(translator.translate(spec, undefined, { baseUrl: 'https://other.test/v1' }), /not configured/);
  assert.equal(calls, 0);
  assert.equal(await translator.translate(spec), '译文');
  payload = { choices: [{ message: { content: 'partial' }, finish_reason: 'length' }] };
  await assert.rejects(translator.translate(spec), /OpenAI Chat translation request failed/);
  const abort = new AbortController();
  const reason = new Error('caller cancelled');
  abort.abort(reason);
  await assert.rejects(translator.translate(spec, abort.signal), (error) => error === reason);
  assert.equal(calls, 2);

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
