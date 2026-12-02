import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection';
import { describeError } from '../describe-error.ts';
import type { TranslationDispatcher } from './dispatcher.ts';


export const REPLY_ROUTE_PATH = '/api/dsh-chat-translate/translate-reply';

export const TEST_CHANNEL_ROUTE_PATH = '/api/dsh-chat-translate/test-channel';

function sendJson(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function readJson(request: Request): Promise<
  { ok: true; value: any } | { ok: false; response: Response }
> {
  try {
    return { ok: true, value: await request.json() };
  } catch {
    return { ok: false, response: sendJson(400, { ok: false, error: 'Invalid JSON body' }) };
  }
}

export function createFetchRoutes(
  dispatcher: TranslationDispatcher,
  ready: Promise<unknown> = Promise.resolve()
): ConnectionFetchRoute[] {
  const reply: ConnectionFetchRoute = {
    path: REPLY_ROUTE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      await ready;
      try {
        const body = await readJson(request);
        if (!body.ok) return body.response;
        const rawBlocks: unknown = body.value?.blocks;
        const blocks = Array.isArray(rawBlocks)
          ? rawBlocks.filter((block): block is string => typeof block === 'string')
          : [];
        if (blocks.length === 0) {
          return sendJson(200, { ok: true, results: [] });
        }
        const results = await dispatcher.translateReplyBlocks(blocks);
        return sendJson(200, { ok: true, results });
      } catch (err: any) {
        return sendJson(500, { ok: false, error: describeError(err) });
      }
    },
  };

  const testChannel: ConnectionFetchRoute = {
    path: TEST_CHANNEL_ROUTE_PATH,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      await ready;
      try {
        const body = await readJson(request);
        if (!body.ok) return body.response;
        const channelId = typeof body.value.channel === 'string' ? body.value.channel : '';
        const result = await dispatcher.testChannel(channelId);
        return sendJson(200, result);
      } catch (err: any) {
        return sendJson(500, { ok: false, error: describeError(err) });
      }
    },
  };

  return [reply, testChannel];
}
