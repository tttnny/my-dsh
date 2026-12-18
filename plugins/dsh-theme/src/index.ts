import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Context, Volatile } from '@deepseek-ai/cordis';

import { FONT_FILES, FONTS_PATH, FONT_SPECS, ROUTE_PREFIX } from './shared/fonts.ts';
import type { FontFile } from './shared/fonts.ts';
import { SETTINGS_NAMESPACE } from './shared/config.ts';

export { Config } from './config.ts';

export const name = 'dsh-theme';

export const inject: string[] = [];

interface RouteRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string | readonly string[] | undefined>;
}

interface RouteResponse {
  writeHead(status: number, headers?: Record<string, string>): void;
  end(body?: Buffer): void;
}

interface WebServerHandle {
  register(route: {
    kind: 'prefix';
    path: string;
    handler: (request: RouteRequest, response: RouteResponse) => void | Promise<void>;
  }): () => void;
}

interface SettingsHandle {
  configure(presentation: { auto?: boolean }, owner?: unknown): () => void;
}

interface TranslationHostContext {
  on(event: 'loader/volatile-update', listener: () => void): () => void;
  provide(name: string, signal: AbortSignal): () => void;
}

interface HostConfig {
  thirdPartyTranslation?: Volatile<boolean>;
}

const FONT_DIRECTORY = fileURLToPath(new URL('../assets/fonts/', import.meta.url));

const CACHE_CONTROL = 'private, max-age=86400';

interface CachedFont {
  readonly body: Buffer;
  readonly etag: string;
}

export type FontReader = (path: string) => Promise<Buffer>;

export interface FontServiceOptions {
  readonly directory?: string;
  readonly readFile?: FontReader;
}

export interface FontService {
  readonly handler: (request: RouteRequest, response: RouteResponse) => Promise<void>;
  readonly preload: Promise<void>;
}

function isFontFile(value: string): value is FontFile {
  return Object.hasOwn(FONT_FILES, value);
}

function etagOf(body: Buffer): string {
  return `"${createHash('sha256').update(body).digest('base64url')}"`;
}

function headerValue(headers: RouteRequest['headers'], name: string): string | undefined {
  if (headers === undefined) return undefined;
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name) continue;
    if (typeof value === 'string') return value;
    return value?.join(',');
  }
  return undefined;
}

function matchesIfNoneMatch(header: string, etag: string): boolean {
  const normalize = (value: string): string => value.trim().replace(/^W\//, '');
  const expected = normalize(etag);
  return header.split(',').some((candidate) => {
    const value = candidate.trim();
    return value === '*' || normalize(value) === expected;
  });
}

export function createFontService(options: FontServiceOptions = {}): FontService {
  const directory = options.directory ?? FONT_DIRECTORY;
  const read = options.readFile ?? ((path: string) => readFile(path));
  const cache = new Map<FontFile, Promise<CachedFont | null>>();

  const load = (file: FontFile): Promise<CachedFont | null> => {
    const cached = cache.get(file);
    if (cached !== undefined) return cached;
    const pending = (async (): Promise<CachedFont | null> => {
      try {
        const body = await read(join(directory, file));
        return { body, etag: etagOf(body) };
      } catch {
        cache.delete(file);
        return null;
      }
    })();
    cache.set(file, pending);
    return pending;
  };

  const preload = Promise.all(FONT_SPECS.map((spec) => load(spec.file))).then(() => undefined);

  const handler = async (request: RouteRequest, response: RouteResponse): Promise<void> => {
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
    const entry = await load(file);
    if (entry === null) {
      response.writeHead(404);
      response.end();
      return;
    }
    const validators = {
      etag: entry.etag,
      'cache-control': CACHE_CONTROL,
      'x-content-type-options': 'nosniff',
    };
    const ifNoneMatch = headerValue(request.headers, 'if-none-match');
    if (ifNoneMatch !== undefined && matchesIfNoneMatch(ifNoneMatch, entry.etag)) {
      response.writeHead(304, validators);
      response.end();
      return;
    }
    response.writeHead(200, {
      ...validators,
      'content-type': FONT_FILES[file],
      'content-length': String(entry.body.byteLength),
    });
    response.end(method === 'HEAD' ? undefined : entry.body);
  };

  return { handler, preload };
}

export function apply(ctx: Context, config?: HostConfig): void {
  const service = createFontService();
  ctx.inject(['webServer'], (injected) => {
    const server = (injected as Context & { webServer: WebServerHandle }).webServer;
    try {
      return server.register({ kind: 'prefix', path: ROUTE_PREFIX, handler: service.handler });
    } catch (error) {
      ctx.logger?.warn?.(`${name}: font route unavailable: ${(error as { message?: string } | null)?.message ?? String(error)}`);
      return;
    }
  });
  ctx.inject(['settings'], (injected) => {
    const settings = (injected as unknown as { settings?: SettingsHandle }).settings;
    if (settings === undefined) return;
    const fiber = (ctx as unknown as { fiber?: unknown }).fiber;
    injected.effect(
      () => settings.configure({ auto: false }, fiber),
      `${SETTINGS_NAMESPACE}: settings page policy`,
    );
  });
  const host = ctx as unknown as Partial<TranslationHostContext>;
  if (config?.thirdPartyTranslation !== undefined && typeof host.provide === 'function' && typeof host.on === 'function') {
    const thirdParty = config.thirdPartyTranslation;
    const provide = host.provide.bind(host);
    const on = host.on.bind(host);
    ctx.effect(() => {
      let disable: (() => void) | undefined;
      const sync = (): void => {
        if (!thirdParty.get()) {
          disable?.();
          disable = undefined;
        } else if (disable === undefined) {
          const lifetime = new AbortController();
          const unregister = provide('nativePlusTranslation', lifetime.signal);
          disable = () => {
            lifetime.abort(new Error('Third-party translation disabled'));
            unregister();
          };
        }
      };
      sync();
      const unsubscribe = on('loader/volatile-update', sync);
      return () => {
        unsubscribe();
        disable?.();
      };
    }, `${SETTINGS_NAMESPACE}: third-party translation`);
  }
}
