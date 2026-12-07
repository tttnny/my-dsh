import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Context } from '@deepseek-ai/cordis';

import { FONT_FILES, FONTS_PATH, ROUTE_PREFIX } from './shared/fonts.ts';
import type { FontFile } from './shared/fonts.ts';

export const name = 'dsh-claude-fonts';

export const inject: string[] = [];

interface RouteRequest {
  method?: string;
  url?: string;
}

interface RouteResponse {
  writeHead(status: number, headers?: Record<string, string>): void;
  end(body?: Buffer): void;
}

interface WebServerHandle {
  register(route: {
    kind: 'prefix';
    path: string;
    handler: (request: RouteRequest, response: RouteResponse) => void;
  }): () => void;
}

const FONT_DIRECTORY = fileURLToPath(new URL('../assets/fonts/', import.meta.url));
const CACHE = new Map<string, Buffer>();

function isFontFile(value: string): value is FontFile {
  return Object.hasOwn(FONT_FILES, value);
}

function readFont(name: string): Buffer | null {
  const cached = CACHE.get(name);
  if (cached !== undefined) return cached;
  try {
    const body = readFileSync(join(FONT_DIRECTORY, name));
    CACHE.set(name, body);
    return body;
  } catch {
    return null;
  }
}

function serveFont(request: RouteRequest, response: RouteResponse): void {
  const method = request.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    response.writeHead(405, { allow: 'GET, HEAD' });
    response.end();
    return;
  }
  const rawPath = (request.url ?? '/').split('?')[0];
  let pathname: string;
  try {
    pathname = new URL(rawPath, 'http://local').pathname;
  } catch {
    response.writeHead(404);
    response.end();
    return;
  }
  if (rawPath !== pathname) {
    response.writeHead(404);
    response.end();
    return;
  }
  const file = pathname.startsWith(FONTS_PATH) ? pathname.slice(FONTS_PATH.length) : '';
  if (!isFontFile(file)) {
    response.writeHead(404);
    response.end();
    return;
  }
  const body = readFont(file);
  if (body === null) {
    response.writeHead(404);
    response.end();
    return;
  }
  response.writeHead(200, {
    'content-type': FONT_FILES[file],
    'content-length': String(body.byteLength),
    'cache-control': 'private, max-age=86400',
    'x-content-type-options': 'nosniff',
  });
  response.end(method === 'HEAD' ? undefined : body);
}

export function apply(ctx: Context): void {
  ctx.inject(['webServer'], (injected) => {
    const server = (injected as Context & { webServer: WebServerHandle }).webServer;
    try {
      return server.register({ kind: 'prefix', path: ROUTE_PREFIX, handler: serveFont });
    } catch (error) {
      ctx.logger?.warn?.(`${name}: font route unavailable: ${(error as { message?: string } | null)?.message ?? String(error)}`);
      return;
    }
  });
}
