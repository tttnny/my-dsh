
const ENDPOINT_PATHS = ['/v1/systemone', '/systemone'] as const;

export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}

export function isInsecureHttpEndpoint(endpoint: string): boolean {
  const url = URL.parse(endpoint.trim());
  return url !== null && url.protocol === 'http:' && !isLoopbackHostname(url.hostname);
}

export function resolveEndpointUrl(input: unknown): string {
  const trimmed = typeof input === 'string' ? input.trim() : '';
  const url = URL.parse(trimmed);
  if (url === null || (url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) return '';
  const pathname = url.pathname.replace(/\/+$/, '');
  url.pathname = ENDPOINT_PATHS.some((path) => pathname.endsWith(path))
    ? pathname
    : pathname + (pathname.endsWith('/v1') ? '/systemone' : ENDPOINT_PATHS[0]);
  return url.href;
}
