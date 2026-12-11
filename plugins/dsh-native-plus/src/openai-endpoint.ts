export const OPENAI_BASE_URL_PATTERN = /^(?:https?:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?)?$/i;

export function openAIKeyRef(endpoint: string): string {
  const suffix = Array.from(new TextEncoder().encode(endpoint), byte => byte.toString(16).padStart(2, '0')).join('');
  return `NATIVE_PLUS_TRANSLATION_KEY_${suffix}`;
}

export function openAIEndpoint(base: string): string | undefined {
  try {
    const endpoint = new URL(base.trim());
    if (!['https:', 'http:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return undefined;
    endpoint.pathname = `${endpoint.pathname.replace(/\/+$/, '')}/chat/completions`;
    return endpoint.href;
  } catch {
    return undefined;
  }
}
