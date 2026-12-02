
const ENDPOINT_PATHS = ['/v1/systemone', '/systemone'] as const;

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
