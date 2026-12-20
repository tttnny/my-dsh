import type { Context } from '@deepseek-ai/cordis'
import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-llm'
import { MODEL_FACTS_PATH, type ModelFactsRow } from './model-facts-protocol.ts'

export function apply(ctx: Context): void {
  ctx.inject(['connection', 'llm'], (scope) => {
    const { connection } = scope as Context & { connection: HostConnectionHandle }
    return connection.fetch.register({
      path: MODEL_FACTS_PATH,
      methods: ['GET'],
      requestBody: 'buffered',
      async fetch(request) {
        try {
          const llm = scope.llm
          const rows: ModelFactsRow[] = []
          for (const provider of llm.listProviders()) {
            const models = await llm.listModels(provider.id).catch(() => [])
            const resolved = await Promise.allSettled(models.map(async (model): Promise<ModelFactsRow> => {
              const info = await llm.resolveModelInfo(provider.id, model.id, request.signal)
              return {
                provider: provider.id,
                model: model.id,
                ...(info.context === undefined ? {} : { contextWindow: info.context.contextWindow }),
                ...(info.inputModalities === undefined ? {} : { inputModalities: info.inputModalities }),
              }
            }))
            for (const result of resolved) if (result.status === 'fulfilled') rows.push(result.value)
          }
          return Response.json(rows, { headers: { 'Cache-Control': 'no-store' } })
        } catch {
          return new Response(null, { status: 503 })
        }
      },
    })
  })
}
