import type { SettingsFormScope } from '@deepseek-ai/dsh-client-ui-primitives/client';

type Fields = Record<string, unknown>;
type Scope = SettingsFormScope<Fields>;

function withHostLanguage(local: unknown, host: unknown): Fields {
  const result = { ...local as Fields };
  delete result.targetLanguage;
  if (host && Object.hasOwn(host, 'targetLanguage')) result.targetLanguage = (host as Fields).targetLanguage;
  return result;
}

export function translationScope(local: Scope, host: Scope): Scope {
  let revision = 0;
  let localRevision: number | undefined;
  let hostRevision: number | undefined;
  function getSnapshot() {
    const settings = local.getSnapshot();
    const native = host.getSnapshot();
    if (localRevision !== settings.revision || hostRevision !== native.revision) {
      localRevision = settings.revision;
      hostRevision = native.revision;
      revision++;
    }
    return {
      status: settings.status === 'ready' ? native.status : settings.status,
      writable: settings.writable && native.writable,
      value: withHostLanguage(settings.value, native.value),
      base: withHostLanguage(settings.base, native.base),
      user: withHostLanguage(settings.user, native.user),
      revision,
    };
  }
  return {
    getSnapshot,
    subscribe(listener) {
      const offLocal = local.subscribe(listener);
      const offHost = host.subscribe(listener);
      return () => { offLocal(); offHost(); };
    },
    async mutate(ops, expected) {
      const current = getSnapshot();
      if (!current.writable || (expected !== undefined && expected !== current.revision)) return false;
      const language = ops.filter(op => op.path[0] === 'targetLanguage');
      const other = ops.filter(op => op.path[0] !== 'targetLanguage');
      const localVersion = localRevision;
      if (language.length && !await host.mutate(language, hostRevision)) return false;
      return !other.length || local.mutate(other, localVersion);
    },
  };
}
