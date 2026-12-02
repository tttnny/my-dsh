import type { Context } from '@deepseek-ai/cordis'
import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-llm'
import { ACCOUNT_FACTS_PATH, ACCOUNT_PROVIDER, type AccountModelFacts } from './account-model-facts.ts'

export function apply(ctx: Context): void {
  ctx.inject(['connection', 'llm'], (scope) => {
    const { connection } = scope as Context & { connection: HostConnectionHandle }
    return connection.fetch.register({
      path: ACCOUNT_FACTS_PATH,
      methods: ['GET'],
      requestBody: 'buffered',
      async fetch(request) {
        try {
          const llm = scope.llm
          const models = llm.listProviders().some((provider) => provider.id === ACCOUNT_PROVIDER)
            ? await llm.listModels(ACCOUNT_PROVIDER)
            : []
          const resolved = await Promise.allSettled(models.map(async (model): Promise<AccountModelFacts> => {
            const info = await llm.resolveModelInfo(ACCOUNT_PROVIDER, model.id, request.signal)
            return {
              id: model.id,
              ...(info.context === undefined ? {} : { contextWindow: info.context.contextWindow }),
              ...(info.inputModalities === undefined ? {} : { inputModalities: info.inputModalities }),
            }
          }))
          const rows = resolved.flatMap((result) => result.status === 'fulfilled' ? [result.value] : [])
          return Response.json(rows, { headers: { 'Cache-Control': 'no-store' } })
        } catch {
          return new Response(null, { status: 503 })
        }
      },
    })
  })
}
