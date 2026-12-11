
import type { ConnectionFetchRoute } from '@deepseek-ai/dsh-client-connection';

import { STATUS_ROUTE_PATH, type KimiCuStatus } from '../shared/status.ts';

export function createStatusRoute(
  detect: (refresh?: boolean) => Promise<KimiCuStatus>,
): ConnectionFetchRoute {
  return {
    path: STATUS_ROUTE_PATH,
    methods: ['GET'],
    requestBody: 'buffered',
    fetch: async (request: Request) => {
      try {
        const refresh = new URL(request.url).searchParams.get('refresh') === '1';
        const status = await detect(refresh);
        return new Response(JSON.stringify(status), {
          status: 200,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      } catch (error) {
        return new Response(
          JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          },
        );
      }
    },
  };
}
