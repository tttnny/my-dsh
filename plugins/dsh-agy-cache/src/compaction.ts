import type { GenerateOptions, RequestMessage, StreamChunk, ToolSchema } from '@deepseek-ai/dsh-llm';
import type { Session } from '@deepseek-ai/dsh-session';
import { canonicalizeToolHistory, canonicalizeTools, sameContent, sameMessage, type ToolSchemaCache } from './requests.ts';

const COMPACTION_PREFIX = 'You are performing a CONTEXT CHECKPOINT COMPACTION.';

export type CompactionPlan<P extends string = string> = {
  primary: GenerateOptions<P>;
  fallback?: GenerateOptions<P>;
  changed: boolean;
  retryOnOverflow: boolean;
  retryOnToolOrEmpty: boolean;
};

export function prepareCompaction<P extends string>(
  request: GenerateOptions<P>,
  session: Session,
  project: (messages: readonly RequestMessage[], tools?: readonly ToolSchema[]) => RequestMessage[] | undefined,
  toolCache?: ToolSchemaCache,
): CompactionPlan<P> | undefined {
  if (request.purpose !== 'compaction' || session.id !== request.sessionId) return;
  const header = session.requestHeader();
  const route = header?.config;
  const sameRoute = route?.provider === request.provider && route?.model === request.model;
  const headerTools = header?.tools;
  const inheritTools = sameRoute && !request.tools?.length && Boolean(headerTools?.length);
  const rawTools = request.tools?.length ? request.tools : (inheritTools ? headerTools : undefined);
  const activeTools = canonicalizeTools(rawTools, toolCache);
  const canonicalHistory = canonicalizeToolHistory(request.toolHistory, toolCache);
  const reasoningEffort = !request.reasoningEffort && sameRoute ? route.reasoningEffort : request.reasoningEffort;
  const projectForRoute = (msgs: readonly RequestMessage[]) => sameRoute ? project(msgs, activeTools) : undefined;
  const projectedOriginal = projectForRoute(request.messages);
  const fallbackMessages = projectedOriginal ?? request.messages;
  let primaryMessages = fallbackMessages;
  let expanded = false;
  const last = request.messages.at(-1);
  const canExpand = sameRoute
    && last?.role === 'user'
    && !last.id
    && last.content.length === 1
    && last.content[0].type === 'text'
    && last.content[0].text.startsWith(COMPACTION_PREFIX);
  if (canExpand && last.content[0].type === 'text') {
    const surface = session.deriveMessages();
    const head = request.messages[0]?.role === 'system' ? 1 : 0;
    const offset = surface[0]?.role === 'system' ? 1 : 0;
    const region = request.messages.slice(head, -1);
    const systemOk = head === offset && (!head || sameContent(request.messages[0].content, surface[0].content));
    const prefixOk = systemOk && region.length > 0 && surface.length >= offset + region.length
      && region.every((m, i) => sameMessage(m, surface[offset + i]));
    if (prefixOk) {
      const tail = surface.slice(offset + region.length);
      let end = tail.length;
      while (end > 0 && tail[end - 1].role === 'user') end--;
      const sentTail = tail.slice(0, end);
      const tailEnd = sentTail.at(-1);
      const noSystemInTail = !sentTail.some(m => m.role === 'system');
      const atTurnBoundary = tailEnd?.role === 'assistant' && !tailEnd.content.some(b => b.type === 'tool-call');
      const atToolBoundary = tailEnd?.role === 'tool';
      if (sentTail.length > 0 && noSystemInTail && (atTurnBoundary || atToolBoundary)) {
        const scopeNote = `Compaction scope boundary: The final ${sentTail.length} message(s) after the compacted region will remain verbatim in the conversation after compaction. Summarize only the earlier history before that boundary; do not repeat verbatim content from the retained tail.\n\n`;
        const scopedLast: RequestMessage = {
          ...last,
          content: [{ type: 'text', text: scopeNote + last.content[0].text }],
        };
        const rawExpanded = [...request.messages.slice(0, head), ...region, ...sentTail, scopedLast];
        primaryMessages = projectForRoute(rawExpanded) ?? rawExpanded;
        expanded = true;
      }
    }
  }
  const toolsChanged = inheritTools || (Boolean(request.tools?.length) && activeTools !== request.tools);
  const historyChanged = canonicalHistory !== request.toolHistory;
  const alignMaxTokens = sameRoute && request.maxTokens !== route.maxTokens;
  const effortPatch = reasoningEffort ? { reasoningEffort } : {};
  const toolsPatch = toolsChanged && activeTools ? { tools: [...activeTools] } : {};
  const historyPatch = historyChanged ? { toolHistory: canonicalHistory } : {};
  const maxTokensPatch = alignMaxTokens ? { maxTokens: route.maxTokens } : {};
  const changed = primaryMessages !== request.messages || reasoningEffort !== request.reasoningEffort || toolsChanged || historyChanged || alignMaxTokens;
  const hasTools = Boolean(activeTools?.length || canonicalHistory?.tools.length || canonicalHistory?.updates.some(u => u.additions.length));
  const retryOnOverflow = expanded;
  const retryOnToolOrEmpty = expanded || (sameRoute && hasTools);
  if (!changed && !retryOnOverflow && !retryOnToolOrEmpty) return;
  return {
    primary: changed ? { ...request, ...effortPatch, ...toolsPatch, ...historyPatch, ...maxTokensPatch, messages: primaryMessages } : request,
    fallback: (retryOnOverflow || retryOnToolOrEmpty)
      ? { ...request, ...effortPatch, tools: undefined, toolHistory: undefined, messages: fallbackMessages }
      : undefined,
    changed,
    retryOnOverflow,
    retryOnToolOrEmpty,
  };
}

export async function* safeCompactionStream(
  primary: () => AsyncIterable<StreamChunk>,
  fallback: () => AsyncIterable<StreamChunk>,
  options: { retryOnOverflow: boolean; retryOnToolOrEmpty: boolean; signal?: AbortSignal },
): AsyncGenerator<StreamChunk> {
  const chunks: StreamChunk[] = [];
  let hasText = false;
  let finish: Extract<StreamChunk, { type: 'finish' }> | undefined;
  for await (const chunk of primary()) {
    chunks.push(chunk);
    if (chunk.type === 'text-delta' && chunk.text.trim().length > 0) hasText = true;
    else if (chunk.type === 'block-end' && chunk.block.type === 'text' && chunk.block.text.trim().length > 0) hasText = true;
    else if (chunk.type === 'finish') finish = chunk;
  }
  if (options.signal?.aborted || !finish) {
    for (const chunk of chunks) yield chunk;
    return;
  }
  const emptyError = finish.reason.kind === 'error' && finish.reason.failure.code === 'EMPTY_RESPONSE';
  const toolOrEmpty = options.retryOnToolOrEmpty
    && (finish.reason.kind === 'tool-calls' || emptyError || (finish.reason.kind === 'stop' && !hasText));
  const overflowed = options.retryOnOverflow
    && finish.reason.kind === 'error' && finish.reason.failure.code === 'CONTEXT_WINDOW_EXCEEDED';
  if (!toolOrEmpty && !overflowed) {
    for (const chunk of chunks) yield chunk;
    return;
  }
  yield* fallback();
}
