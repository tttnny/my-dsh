export const OPENAI_BASE_URL_PATTERN = /^(?:https:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?|http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/[^\s?#]*)?)?$/i;

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export function openAIKeyRef(endpoint: string): string {
  const suffix = Array.from(new TextEncoder().encode(endpoint), byte => byte.toString(16).padStart(2, '0')).join('');
  return `NATIVE_PLUS_TRANSLATION_KEY_${suffix}`;
}

export function openAIEndpoint(base: string): string | undefined {
  try {
    const endpoint = new URL(base.trim());
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return undefined;
    if (endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && LOOPBACK_HOSTS.has(endpoint.hostname))) return undefined;
    const pathname = endpoint.pathname.replace(/\/+$/, '');
    endpoint.pathname = pathname.endsWith('/chat/completions') ? pathname : `${pathname}/chat/completions`;
    return endpoint.href;
  } catch {
    return undefined;
  }
}
