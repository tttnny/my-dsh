import type { Context } from '@deepseek-ai/cordis'
import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-llm'
import { MODEL_FACTS_PATH, type ModelFactsRow } from './model-facts-protocol.ts'

const CACHE_TTL_MS = 30_000

export function apply(ctx: Context): void {
  ctx.inject(['connection', 'llm'], (scope) => {
    const { connection, llm } = scope as Context & { connection: HostConnectionHandle }
    let cache: { readonly rows: ModelFactsRow[]; readonly at: number } | undefined
    let inflight: Promise<ModelFactsRow[]> | undefined
    const lifetime = new AbortController()
    const invalidate = (): void => { cache = undefined }
    const offAdapters = scope.on('llm/adapters-updated', invalidate)
    const offModels = scope.on('llm/models-updated', invalidate)

    const collect = async (): Promise<ModelFactsRow[]> => {
      let complete = true
      const settled = await Promise.allSettled(llm.listProviders().map(async (provider) => {
        const models = await llm.listModels(provider.id)
        const resolved = await Promise.allSettled(models.map(async (model): Promise<ModelFactsRow> => {
          const info = await llm.resolveModelInfo(provider.id, model.id, lifetime.signal)
          const inputModalities = info.inputModalities ?? model.inputModalities
          return {
            provider: provider.id,
            model: model.id,
            ...(info.context === undefined ? {} : { contextWindow: info.context.contextWindow }),
            ...(inputModalities === undefined ? {} : { inputModalities }),
          }
        }))
        return resolved.flatMap((result) => result.status === 'fulfilled' ? [result.value] : [])
      }))
      const rows: ModelFactsRow[] = []
      for (const result of settled) {
        if (result.status === 'fulfilled') rows.push(...result.value)
        else complete = false
      }
      if (complete) cache = { rows, at: Date.now() }
      return rows
    }

    const disposeRoute = connection.fetch.register({
      path: MODEL_FACTS_PATH,
      methods: ['GET'],
      requestBody: 'buffered',
      async fetch() {
        try {
          let rows: ModelFactsRow[]
          if (cache !== undefined && Date.now() - cache.at < CACHE_TTL_MS) {
            rows = cache.rows
          } else {
            inflight ??= collect().finally(() => { inflight = undefined })
            rows = await inflight
          }
          return Response.json(rows, { headers: { 'Cache-Control': 'no-store' } })
        } catch {
          return new Response(null, { status: 503 })
        }
      },
    })
    return () => {
      disposeRoute()
      lifetime.abort()
      offAdapters()
      offModels()
    }
  })
}
