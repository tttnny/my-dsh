import { JudgeBudget } from './judge-budget.ts';
import {
  PROBE_OPTION_ID, buildJudgeRequest, buildProbeRequest, readChoice, readJudgeAnswer, selectableRows,
} from './judge-prompt.ts';
import type { JudgeMetrics, JudgeOutcome, ProbeOutcome, TypeRow } from './types.ts';

export interface JudgeEndpoint {
  url: string;
  model: string;
  apiKey: string;
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

async function requestJudge(
  budget: JudgeBudget, endpoint: JudgeEndpoint, body: unknown, fetchImpl: FetchLike,
): Promise<unknown> {
  return budget.run(async (signal) => {
    const response = await fetchImpl(endpoint.url.trim(), {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        ...endpoint.apiKey.trim() === '' ? {} : { authorization: `Bearer ${endpoint.apiKey.trim()}` },
      },
      body: JSON.stringify(body),
      signal,
    });
    signal.throwIfAborted();
    if (!response.ok) throw new Error('Judge endpoint failed');
    return response.json();
  });
}

/** Test the endpoint with one fixed option, independent of the configured task types. */
export async function probeJudge(
  endpoint: JudgeEndpoint, fetchImpl: FetchLike = fetch, sharedBudget?: JudgeBudget,
): Promise<ProbeOutcome> {
  if (endpoint.url.trim() === '' || endpoint.model.trim() === '') {
    return { ok: false, latencyMs: sharedBudget?.elapsed() ?? 0, reason: 'unconfigured' };
  }
  const budget = sharedBudget ?? new JudgeBudget();
  try {
    const payload = await requestJudge(budget, endpoint, buildProbeRequest(endpoint.model.trim()), fetchImpl);
    return Number(readChoice(payload)) === Number(PROBE_OPTION_ID)
      ? { ok: true, latencyMs: budget.elapsed() }
      : { ok: false, latencyMs: budget.elapsed(), reason: 'unmatched' };
  } catch {
    return { ok: false, latencyMs: budget.elapsed(), reason: budget.expired() ? 'timeout' : 'unreachable' };
  } finally {
    if (sharedBudget === undefined) budget.dispose();
  }
}

/** Classify one task using the caller’s deadline when it also needs to preflight a route. */
export async function judgeTaskType(
  endpoint: JudgeEndpoint, rows: readonly TypeRow[], subject: string,
  fetchImpl: FetchLike = fetch, sharedBudget?: JudgeBudget,
): Promise<JudgeOutcome> {
  const budget = sharedBudget ?? new JudgeBudget();
  const model = endpoint.model.trim();
  let metrics: JudgeMetrics | undefined;
  try {
    const offered = selectableRows(rows);
    if (endpoint.url.trim() === '' || model === '' || offered.length === 0) {
      return { kind: 'fallback', reason: 'unreachable', latencyMs: budget.elapsed() };
    }
    budget.check();
    metrics = { judgeModel: model, optionCount: offered.length, subjectLength: subject.length };
    const payload = await requestJudge(budget, endpoint, buildJudgeRequest(offered, model, subject), fetchImpl);
    const decision = readJudgeAnswer(payload, offered);
    const latencyMs = budget.elapsed();
    if (decision.kind === 'row') return { kind: 'matched', row: decision.row, latencyMs, metrics };
    return { kind: 'fallback', reason: decision.kind === 'none' ? 'no-match' : 'unmatched', latencyMs, metrics };
  } catch {
    const reason = budget.expired() ? 'timeout' : 'unreachable';
    return { kind: 'fallback', reason, latencyMs: budget.elapsed(), metrics };
  } finally {
    if (sharedBudget === undefined) budget.dispose();
  }
}
