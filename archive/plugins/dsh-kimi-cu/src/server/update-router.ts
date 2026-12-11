
import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection';

import { UPDATE_ROUTE_PATH, type UpdateEvent } from '../shared/update.ts';
import type { Updater } from './update.ts';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

export function createUpdateRoute(updater: Updater): ConnectionFetchRoute {
  return {
    path: UPDATE_ROUTE_PATH,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: async (request: Request) => {
      if (request.method === 'GET') {
        try {
          if (new URL(request.url).searchParams.has('status')) return json(updater.status());
          return json(await updater.check());
        } catch (error) {
          return json({ error: error instanceof Error ? error.message : String(error) }, 500);
        }
      }

      const encoder = new TextEncoder();
      let closed = false;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const emit = (event: UpdateEvent): void => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(JSON.stringify(event) + '\n'));
            } catch {
              closed = true;
            }
          };
          void updater.run(emit)
            .catch((error: unknown) => {
              emit({ type: 'error', kind: 'unknown', raw: error instanceof Error ? error.message : String(error) });
            })
            .finally(() => {
              if (closed) return;
              closed = true;
              controller.close();
            });
        },
        cancel() {
          closed = true;
        },
      });

      return new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    },
  };
}
