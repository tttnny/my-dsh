import { DEFAULT_CONFIG } from '../src/server/config.ts';

export function createFakeSettingsEntry(initial = {}) {
  let userLayer = Object.keys(initial).length > 0 ? { ...initial } : undefined;
  const listeners = new Set();
  const value = () => ({ ...DEFAULT_CONFIG, ...(userLayer ?? {}) });
  const commit = () => {
    const next = value();
    for (const listener of [...listeners]) listener(next);
  };
  return {
    get: value,
    watch: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update: async (patch) => {
      userLayer = { ...(userLayer ?? {}), ...patch };
      commit();
    },
  };
}

export function echoMarkers(text) {
  const matches = [...text.matchAll(/⟪([a-z]{4})(\d+)⟫/g)];
  return matches
    .map((match, index) => {
      const start = match.index + match[0].length;
      const end = index + 1 < matches.length ? matches[index + 1].index : text.length;
      return match[0] + '\n译:' + text.slice(start, end).trim();
    })
    .join('\n\n');
}

export function createFakeCredentials(initialKey = '') {
  let key = initialKey;
  return {
    resolve: async (ref) =>
      ref === 'TRANSLATE_API_KEY' && key ? { value: key, source: 'file' } : undefined,
    describe: async (ref) => ({
      configured: Boolean(ref === 'TRANSLATE_API_KEY' && key),
      writable: true,
    }),
    set: async (ref, value) => {
      if (ref === 'TRANSLATE_API_KEY') key = value;
    },
    unset: async (ref) => {
      if (ref === 'TRANSLATE_API_KEY') key = '';
    },
  };
}
