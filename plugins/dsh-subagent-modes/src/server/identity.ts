export interface SessionLike {
  readonly header: SessionHeaderLike;
  readonly inheritedEventCount?: number;
  ownEvents?(): readonly SessionEventLike[];
  snapshotEvents(from?: number): readonly SessionEventLike[];
}

export interface SessionHeaderLike {
  readonly id: string;
  readonly parentSession?: string;
  readonly delegationDepth?: number;
  readonly origin?: string;
}

export interface SessionEventLike {
  readonly type: string;
  readonly data?: unknown;
}

export interface AgentLike {
  readonly id: string;
  readonly options?: object;
  readonly session: SessionLike;
}

function ownEventsOf(session: SessionLike): readonly SessionEventLike[] {
  return session.ownEvents?.() ?? session.snapshotEvents(session.inheritedEventCount ?? 0);
}

export function isSubagent(agent: AgentLike): boolean {
  return agent.session.header.origin === 'subagent';
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function readText(block: unknown): string | undefined {
  const data = asRecord(block);
  return data?.type === 'text' && typeof data.text === 'string' ? data.text : undefined;
}

function initialTaskMatches(events: readonly SessionEventLike[], parentId: string, expected: string): boolean {
  const wanted = expected.trim();
  if (wanted === '') return false;
  for (const event of events) {
    const inserted = asRecord(event.data)?.inserted;
    const messages = event.type === 'user/message' ? [event.data]
      : event.type === 'agent/inbox/spliced' && Array.isArray(inserted) ? inserted : [];
    for (const value of messages) {
      const message = asRecord(value);
      const source = asRecord(message?.source);
      if (source?.kind !== 'agent-message' || source.form !== 'relay' || source.senderSessionId !== parentId) continue;
      if (!Array.isArray(message?.content)) continue;
      const texts = message.content.map(readText).filter((text): text is string => text !== undefined);
      if (texts.length === 0) continue;






      const body = texts.slice(1);
      const candidates = [
        body.join('\n').trim(),
        body[0]?.trim() ?? '',
        texts.join('\n').trim(),
      ].filter((text) => text !== '');
      if (candidates.some((body) => body === wanted || body.startsWith(`${wanted}\n`))) return true;
    }
  }
  return false;
}

const DELEGATION_TOOLS: ReadonlySet<unknown> = new Set(['subagent', 'subagent_fork']);

interface DelegatedTask {
  label: string;
  text: string;
  hasExplicitModel: boolean;
}

function matchingCall(data: Record<string, unknown>, label: string): DelegatedTask | undefined {
  if (!DELEGATION_TOOLS.has(data.name)) return undefined;
  let args = data.arguments;
  if (typeof args === 'string') {
    try { args = JSON.parse(args); } catch { return undefined; }
  }
  const call = asRecord(args);
  if (typeof call?.description !== 'string' || call.description.trim() !== label ||
      typeof call.prompt !== 'string' || call.prompt.trim() === '') return undefined;
  return {
    label,
    text: call.prompt.trim(),
    hasExplicitModel: [call.model, call.provider, call.reasoning_effort]
      .some((value) => typeof value === 'string' && value !== ''),
  };
}

function outstandingDelegation(
  events: readonly SessionEventLike[],
  label: string,
  resumedChildId?: string,
): DelegatedTask | undefined {
  const end = resumedChildId === undefined ? events.length : events.findIndex((event) =>
    event.type === 'subagent/catalog' && asRecord(event.data)?.childId === resumedChildId,
  );
  const finished = new Set<string>();
  let task: DelegatedTask | undefined;
  for (let index = end - 1; index >= 0; index -= 1) {
    const { type, data: value } = events[index];
    if (type === 'step/start' || type === 'step/end' || type === 'turn/start' || type === 'turn/end') break;
    const data = asRecord(value);
    if (data === undefined) continue;
    switch (type) {
      case 'tool/result': {
        const id = asRecord(data.message)?.toolCallId;
        if (typeof id === 'string') finished.add(`native:${id}`);
        break;
      }
      case 'tool/ptc-dispatch':
        if (typeof data.subCallId === 'string') finished.add(`ptc:${data.subCallId}`);
        break;
      case 'tool/call': case 'tool/ptc-dispatch-start': {
        const ptc = type === 'tool/ptc-dispatch-start';
        const id = ptc ? data.subCallId : data.callId;
        if (typeof id !== 'string' || finished.has(`${ptc ? 'ptc' : 'native'}:${id}`)) break;
        const candidate = matchingCall(data, label);
        if (candidate === undefined) break;
        if (task !== undefined) return undefined;
        task = candidate;
        break;
      }
    }
  }
  return task;
}

export function hasRecordedRoute(session: SessionLike, resumed: boolean, events = ownEventsOf(session)): boolean {
  const descriptor = events.findIndex((event) => event.type === 'subagent/descriptor');
  const initialSelection = !resumed && descriptor !== -1 ? descriptor + 1 : -1;
  return events.some((event, index) => event.type === 'request/header' ||
    (event.type === 'model/selection' && index !== initialSelection));
}

export function readDelegatedTask(
  agent: AgentLike,
  parentSessionOf: (id: string) => SessionLike | undefined,
  resumed: boolean,
): DelegatedTask | undefined {
  const parentId = agent.session.header.parentSession;
  if (!parentId) return undefined;
  const parent = parentSessionOf(parentId);
  if (parent?.header.id !== parentId) return undefined;
  const own = ownEventsOf(agent.session);
  if (hasRecordedRoute(agent.session, resumed, own)) return undefined;
  const descriptor = [...own].reverse().find((event) => event.type === 'subagent/descriptor');
  const label = asRecord(descriptor?.data)?.label;
  if (typeof label !== 'string' || label.trim() === '') return undefined;
  const task = outstandingDelegation(ownEventsOf(parent), label.trim(), resumed ? agent.id : undefined);
  if (task === undefined) return undefined;
  if (resumed && !initialTaskMatches(own, parentId, task.text)) return undefined;
  return task;
}

export async function resolveRootSessionId(
  startId: string,
  lookup: (id: string) => SessionHeaderLike | undefined | Promise<SessionHeaderLike | undefined>,
): Promise<string | undefined> {
  const seen = new Set<string>([startId]);
  let current = startId;
  for (let hop = 0; hop < 32; hop += 1) {
    const header = await lookup(current);
    if (header?.id !== current) return undefined;
    if (header.origin !== 'subagent' && (header.delegationDepth ?? 0) < 1) return current;
    const parent = header.parentSession;
    if (typeof parent !== 'string' || parent === '' || seen.has(parent)) return undefined;
    seen.add(parent);
    current = parent;
  }
  return undefined;
}

export class RootSessionCache {
  private readonly roots = new Map<string, string>();
  private readonly limit: number;

  constructor(limit = 512) {
    this.limit = limit;
  }

  get(id: string): string | undefined {
    return this.roots.get(id);
  }

  set(id: string, rootId: string): void {
    this.roots.set(id, rootId);
    if (this.roots.size <= this.limit) return;
    const oldest = this.roots.keys().next();
    if (!oldest.done) this.roots.delete(oldest.value);
  }

  delete(id: string): void {
    this.roots.delete(id);
  }

  clear(): void {
    this.roots.clear();
  }

  invalidate(id: string): void {
    for (const [startId, rootId] of this.roots) {
      if (startId === id || rootId === id) this.roots.delete(startId);
    }
  }

  async resolve(
    startId: string,
    lookup: (id: string) => SessionHeaderLike | undefined | Promise<SessionHeaderLike | undefined>,
    cacheKey = startId,
  ): Promise<string | undefined> {
    const cached = this.roots.get(cacheKey);
    if (cached !== undefined) return cached;
    const rootId = await resolveRootSessionId(startId, lookup);
    if (rootId !== undefined) this.set(cacheKey, rootId);
    return rootId;
  }
}
