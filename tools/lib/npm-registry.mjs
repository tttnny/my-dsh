import { setTimeout as sleep } from 'node:timers/promises';

export const defaultRegistry = 'https://registry.npmjs.org';

export async function readRegistry(url, format, timeout, accept) {
  let response;
  try {
    response = await fetch(url, {
      headers: accept ? { accept } : undefined,
      cache: 'no-store', redirect: format === 'arrayBuffer' ? 'error' : 'follow', signal: AbortSignal.timeout(timeout),
    });
    if (response.ok) return await response[format]();
  } catch (cause) {
    throw Object.assign(new Error(`读不到 ${url}：${cause.message}`, { cause }), {
      retryable: !(cause instanceof SyntaxError),
    });
  }
  await response.body?.cancel().catch(() => {});
  if (response.status === 404) return undefined;
  throw Object.assign(new Error(`读不到 ${url}：HTTP ${response.status}`), {
    retryable: response.status === 429 || response.status >= 500,
  });
}

export async function waitForPublishedPackage(registry, name, targets, {
  read = (packument) => packument, waitMs = 15 * 60_000, retryMs = 15_000, onVisible,
} = {}) {
  const url = `${registry}/${name.replace('/', '%2F')}`;
  const fetchPackument = (timeout) => readRegistry(url, 'json', timeout, 'application/json');
  if (targets.length === 0) return fetchPackument(30_000);

  const deadline = Date.now() + waitMs;
  const timeout = () => Math.min(30_000, Math.max(1, deadline - Date.now()));
  const details = targets.map(({ version, tag }) => `${version}（${tag}）`).join('、');
  let lastError;
  let versionSeen = false;
  let tagSeen = false;
  while (Date.now() < deadline) {
    try {
      const packument = await fetchPackument(timeout());
      if (onVisible && !versionSeen && targets.every(({ version }) => Object.hasOwn(packument?.versions ?? {}, version))) {
        versionSeen = true;
        onVisible('版本首次可见');
      }
      const ready = targets.every(({ version, tag }) => (
        Object.hasOwn(packument?.versions ?? {}, version) && packument['dist-tags']?.[tag] === version
      ));
      if (ready) {
        if (!tagSeen) onVisible?.('版本和标签首次匹配');
        tagSeen = true;
        const result = await read(packument, timeout());
        if (result !== undefined) return result;
      }
      lastError = undefined;
    } catch (error) {
      if (!error.retryable) throw error;
      lastError = error;
    }
    const delay = Math.min(retryMs, deadline - Date.now());
    if (delay > 0) await sleep(delay);
  }
  throw new Error(`${name} 等待公开 npm 数据超时：${details}`, { cause: lastError });
}
