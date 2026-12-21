
import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection';
import {
  KEY_STATUS_ROUTE_PATH, LOG_ROUTE_PATH, PROBE_ROUTE_PATH,
  type LogResult, type ProbeResult,
} from '../contract.ts';
import { LOG_PAGE_LIMIT } from './log-store.ts';

export { LOG_ROUTE_PATH, PROBE_ROUTE_PATH } from '../contract.ts';

function sendJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export interface DispatchRouteFace {
  log(): LogResult | Promise<LogResult>;
  probe(signal: AbortSignal): Promise<ProbeResult>;
  keyConfigured(): Promise<boolean>;
}

export function createFetchRoutes(face: DispatchRouteFace): ConnectionFetchRoute[] {
  const log: ConnectionFetchRoute = {
    path: LOG_ROUTE_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async () => {
      try {
        const { entries, recovered } = await face.log();
        return sendJson(200, { ok: true, entries: entries.slice(0, LOG_PAGE_LIMIT), recovered });
      } catch (err) {
        return sendJson(500, { ok: false, error: describe(err) });
      }
    },
  };

  const probe: ConnectionFetchRoute = {
    path: PROBE_ROUTE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        return sendJson(200, await face.probe(request.signal));
      } catch (err) {
        return sendJson(500, { ok: false, error: describe(err) });
      }
    },
  };

  const keyStatus: ConnectionFetchRoute = {
    path: KEY_STATUS_ROUTE_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async () => {
      try {
        return sendJson(200, { configured: await face.keyConfigured() });
      } catch {
        return sendJson(503, { ok: false });
      }
    },
  };

  return [log, probe, keyStatus];
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
