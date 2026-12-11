export const OPENAI_BASE_URL_PATTERN = /^(?:https?:\/\/[^\s/?#@]+(?:\/[^\s?#]*)?)?$/i;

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
