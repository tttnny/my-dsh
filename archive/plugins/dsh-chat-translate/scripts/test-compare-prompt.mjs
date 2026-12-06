import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_PROMPT } from '../src/prompt.ts';
import { buildUserMessage } from '../src/server/adapters/openai.ts';
import { runComparison } from './compare-prompt.mjs';
import { BAD_CHINESE, FOREIGN, GOOD_CHINESE, INJECTION, MARKDOWN, PARAGRAPH_KEEP } from './prompt-samples.mjs';

const tmp = fileURLToPath(new URL('../../../../tmp', import.meta.url));
const translation = '@lynn123411/dsh-chat-translate';
const credentials = '@deepseek-ai/dsh-credentials-local';
const samples = new Map(
  [...BAD_CHINESE, ...FOREIGN, ...GOOD_CHINESE, ...INJECTION, ...MARKDOWN, ...PARAGRAPH_KEEP]
    .map(sample => [buildUserMessage('plain', sample, DEFAULT_PROMPT), sample])
);

async function makeProfile(home, name, config) {
  const dir = join(home, 'profiles', name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'package.json'), '{}');
  const credentialFile = join(dir, '.credentials.yaml');
  const rows = [
    { name: translation, config: { baseUrl: `https://${name}.example/v1`, model: name, ...config } },
    { name: credentials, config: { path: credentialFile } },
  ];
  await writeFile(join(dir, 'cordis.patch.yml'), JSON.stringify(rows));
  await writeFile(credentialFile, JSON.stringify({ version: 1, refs: { TRANSLATE_API_KEY: `fake-key-${name}` } }));
  return dir;
}

async function fixture(t, names = ['a-profile', 'z-profile']) {
  await mkdir(tmp, { recursive: true });
  const home = await mkdtemp(join(tmp, 'compare-prompt-'));
  assert.equal(dirname(home), tmp);
  t.after(() => rm(home, { recursive: true }));
  const dirs = {};
  for (const name of names) dirs[name] = await makeProfile(home, name);
  await writeFile(join(home, '.credentials.yaml'), JSON.stringify({ version: 1, refs: { TRANSLATE_API_KEY: 'wrong-home-key' } }));

  const profilesRead = [];
  const loadModules = () => ({
    appBoot: {
      loadProfileDirectory: (_, dir) => {
        profilesRead.push(dir);
        return { layers: [], patches: JSON.parse(readFileSync(join(dir, 'cordis.patch.yml'), 'utf8')) };
      },
      loadOptionalPatches: () => undefined,
      composeEntries: layers => layers.flat(),
    },
    credentials: {
      resolveSpec: ({ path, dshHome }) => ({ filename: path ?? join(dshHome, '.credentials.yaml') }),
      parseCredentialsDocument: text => ({ refs: new Map(Object.entries(JSON.parse(text).refs)) }),
    },
  });
  const requests = [];
  const fetchImpl = async (url, request) => {
    const { model, messages: [{ content }] } = JSON.parse(request.body);
    requests.push({ url, model, authorization: request.headers.Authorization });
    const sample = samples.get(content);
    assert.ok(sample);
    return { ok: true, json: async () => ({ choices: [{ message: { content: BAD_CHINESE.includes(sample) ? '改写后的句子。' : sample } }] }) };
  };
  const env = { DSH_HOME: home, DSH_PROFILE: 'z-profile', DSH_PROFILE_DIR: dirs['z-profile'] };
  const run = (args = [], overrides = {}) => runComparison({ args, env, loadModules, fetchImpl, log() {}, ...overrides });
  return { run, env, home, dirs, requests, profilesRead };
}

function assertChannel(requests, baseUrl, model, apiKey) {
  assert.ok(requests.length > 0);
  assert.deepEqual(requests, requests.map(() => ({ url: `${baseUrl}/chat/completions`, model, authorization: `Bearer ${apiKey}` })));
}

test('uses the current profile regardless of the order in which profiles were created', async t => {
  for (const names of [['a-profile', 'z-profile'], ['z-profile', 'a-profile']]) {
    const { run, requests, dirs, profilesRead } = await fixture(t, names);
    assert.equal(await run(), true);
    assert.deepEqual(profilesRead, [dirs['z-profile']]);
    assertChannel(requests, 'https://z-profile.example/v1', 'z-profile', 'fake-key-z-profile');
  }
});

test('an explicit profile overrides the inherited profile and each CLI field can override configuration', async t => {
  const { run, requests, dirs, profilesRead } = await fixture(t);
  assert.equal(await run(['--profile', 'a-profile']), true);
  assertChannel(requests.splice(0), 'https://a-profile.example/v1', 'a-profile', 'fake-key-a-profile');

  assert.equal(await run(['--profile', 'a-profile', '--base-url', 'https://override.example/v1/', '--model', 'manual-model']), true);
  assertChannel(requests.splice(0), 'https://override.example/v1', 'manual-model', 'fake-key-a-profile');

  assert.equal(await run(['--profile', 'a-profile', '--api-key', 'manual-key']), true);
  assertChannel(requests, 'https://a-profile.example/v1', 'a-profile', 'manual-key');
  assert.deepEqual(profilesRead, Array(3).fill(dirs['a-profile']));
});

test('all three explicit fields work without any profile or DSH installation', async t => {
  const { run, requests, profilesRead } = await fixture(t);
  assert.equal(await run(['--base-url', 'https://manual.example/v1', '--model', 'manual', '--api-key', 'manual-key'], { env: {} }), true);
  assertChannel(requests, 'https://manual.example/v1', 'manual', 'manual-key');
  assert.deepEqual(profilesRead, []);
});

test('an absent or mismatched profile sends zero requests', async t => {
  const { run, home, env, dirs, requests, profilesRead } = await fixture(t);
  await assert.rejects(run([], { env: { DSH_HOME: home } }), /无法确定 profile/);
  await assert.rejects(run([], { env: { ...env, DSH_PROFILE_DIR: dirs['a-profile'] } }), /不匹配/);
  await assert.rejects(run(['--profile', 'missing']), /无法读取 profile missing 的清单/);
  assert.deepEqual(profilesRead, []);
  assert.equal(requests.length, 0);
});

test('incomplete channel or missing profile credential sends zero requests', async t => {
  const { run, home, dirs, requests } = await fixture(t);
  await makeProfile(home, 'incomplete', { model: '' });
  await assert.rejects(run(['--profile', 'incomplete']), /缺少可确定的 Base URL 或模型/);

  await writeFile(join(dirs['z-profile'], '.credentials.yaml'), '{"version":1,"refs":{}}');
  await assert.rejects(run(), /没有 TRANSLATE_API_KEY/);
  assert.equal(requests.length, 0);
});
