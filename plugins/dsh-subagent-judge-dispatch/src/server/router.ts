
import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection';
import {
  KEY_STATUS_ROUTE_PATH, LOG_ROUTE_PATH, PREVIEW_ROUTE_PATH, PROBE_ROUTE_PATH, SAMPLE_ROUTE_PATH,
  type LogResult, type ProbeResult, type SampleResult,
} from '../contract.ts';
import type { JudgeSubject } from './judge-policy.ts';
import { LOG_PAGE_LIMIT } from './log-store.ts';

export { LOG_ROUTE_PATH, PREVIEW_ROUTE_PATH, PROBE_ROUTE_PATH, SAMPLE_ROUTE_PATH } from '../contract.ts';

function sendJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export interface DispatchRouteFace {
  log(): LogResult | Promise<LogResult>;
  preview(subject: JudgeSubject | undefined, signal: AbortSignal): string | Promise<string>;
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

  const preview: ConnectionFetchRoute = {
    path: PREVIEW_ROUTE_PATH,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        const input = request.method === 'POST' ? await readSubject(request) : undefined;
        if (request.method === 'POST' && input === undefined) return sendJson(400, { ok: false });
        return sendJson(200, { ok: true, preview: await face.preview(input?.subject, request.signal) });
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

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
