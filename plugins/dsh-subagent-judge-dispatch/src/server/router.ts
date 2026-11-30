/**
 * This plugin's exact Fetch routes, carried by Connection's authenticated
 * `/api` transport below the shared channel.
 *
 * Configuration and credential writes use DSH services. These routes serve
 * runtime reads, the connectivity probe and sample judgement.
 * The physical /api carrier requires authentication; Connection's shared Fetch
 * handler checks that the admitted Peer is an owner before invoking any exact
 * route. The exact-route callback receives only Request, not the Peer.
 */

import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection';
import {
  KEY_STATUS_ROUTE_PATH, LOG_ROUTE_PATH, PREVIEW_ROUTE_PATH, PROBE_ROUTE_PATH, SAMPLE_ROUTE_PATH,
  type ProbeResult, type SampleResult,
} from '../contract.ts';
import type { JudgeSubject } from './judge-policy.ts';
import { LOG_PAGE_LIMIT } from './log-store.ts';
import type { LogEntry } from './types.ts';

export { LOG_ROUTE_PATH, PREVIEW_ROUTE_PATH, PROBE_ROUTE_PATH, SAMPLE_ROUTE_PATH } from '../contract.ts';

function sendJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** The Host-side face the routes read. */
export interface DispatchRouteFace {
  log(): LogEntry[] | Promise<LogEntry[]>;
  preview(subject?: JudgeSubject): string;
  probe(signal: AbortSignal): Promise<ProbeResult>;
  keyConfigured(): Promise<boolean>;
  sample(subject: JudgeSubject, signal: AbortSignal, expectedOrigin?: string): Promise<SampleResult>;
}

async function readSubject(request: Request): Promise<{ subject: JudgeSubject; expectedOrigin?: string } | undefined> {
  const body: unknown = await request.json().catch(() => null);
  const data = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {};
  const { task, label = '', expectedOrigin } = data;
  if (typeof task !== 'string' || task.length > 10000 || typeof label !== 'string' || label.length > 500
    || (expectedOrigin !== undefined && (typeof expectedOrigin !== 'string' || expectedOrigin.length > 2048))) return undefined;
  return { subject: { label, text: task }, expectedOrigin };
}

/**
 * Build this plugin's Fetch routes.
 * @param face - the Host-side reads the routes serve.
 * @returns the routes to register on Connection.
 */
export function createFetchRoutes(face: DispatchRouteFace): ConnectionFetchRoute[] {
  const log: ConnectionFetchRoute = {
    path: LOG_ROUTE_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async () => {
      try {
        // The page shows only the tail of the log; the file keeps the rest.
        return sendJson(200, { ok: true, entries: (await face.log()).slice(0, LOG_PAGE_LIMIT) });
      } catch (err) {
        return sendJson(500, { ok: false, error: describe(err) });
      }
    },
  };

  const preview: ConnectionFetchRoute = {
    path: PREVIEW_ROUTE_PATH,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const input = request.method === 'POST' ? await readSubject(request) : undefined;
        if (request.method === 'POST' && input === undefined) return sendJson(400, { ok: false });
        return sendJson(200, { ok: true, preview: face.preview(input?.subject) });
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

  const sample: ConnectionFetchRoute = {
    path: SAMPLE_ROUTE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const input = await readSubject(request);
        if (input === undefined || input.subject.text.trim() === '') return sendJson(400, { ok: false });
        return sendJson(200, await face.sample(input.subject, request.signal, input.expectedOrigin));
      } catch {
        return sendJson(500, { ok: false });
      }
    },
  };
  return [log, preview, probe, sample, keyStatus];
}

/** One-line error text for a route failure. */
function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
