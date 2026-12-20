import type { SettingsFormScope } from '@deepseek-ai/dsh-client-ui-primitives/client';

type Fields = Record<string, unknown>;
type Scope = SettingsFormScope<Fields>;

function withHostPreferences(local: unknown, host: unknown, fallbackProvider?: unknown): Fields {
  const result = { ...local as Fields };
  if (!result.provider && fallbackProvider) result.provider = fallbackProvider;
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
      value: withHostPreferences(settings.value, native.value, native.value?.provider),
      base: withHostPreferences(settings.base, native.base, native.value?.provider),
      user: withHostPreferences(settings.user, native.user),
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
