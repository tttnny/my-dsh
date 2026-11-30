/**
 * The configuration card's own state: what the Host serves, what the reader has
 * staged, and what a commit would write.
 *
 * Three rules live here rather than in the component, because each is the kind
 * of thing a render pass must not be trusted with:
 *
 * - A row's sequence number is positional (`1..n`) and is never stored. Duplicate
 *   numbers are therefore impossible by construction rather than by validation.
 * - A control commits on its own terms: a text field when focus leaves it, a
 *   switch or a row action the moment it is used. There is no save button, so a
 *   half-typed endpoint reaches a delegation only if the reader leaves the field
 *   — the same moment they would have pressed save.
 * - A commit that did not land is reported in the section that attempted it, and
 *   the drafts stay for the next attempt. The shared configuration form answers
 *   `false` for a refusal, which is not a rejection: treating it as success would
 *   show a saved page over a document the Host never accepted.
 *
 * The model and effort options come from the Host's own "models subagents may
 * choose" setting and the adapter catalogue, so the plugin never keeps a second
 * list that could drift from it. The judgement key is write-only over the DSH
 * credentials service, which is why no key value is ever part of this state.
 */

import { DEFAULT_ENABLED } from '../../enablement.ts';
import {
  KEY_STATUS_ROUTE_PATH, LOG_ROUTE_PATH, PREVIEW_ROUTE_PATH, PROBE_ROUTE_PATH, SAMPLE_ROUTE_PATH,
  type SampleResult,
} from '../../contract.ts';
import { isOfferedRow, isSelectableRow } from '../../server/judge-prompt.ts';
import type { LogEntry as LogRow } from '../../server/types.ts';
import { judgeKeyRef, judgeOrigin, type CredentialsRemoteLike } from '../../server/credentials.ts';

export type { CredentialsRemoteLike };
export type { SampleResult } from '../../contract.ts';

/** One type row as the page edits it; `id` is derived, never stored. */
export interface TypeRowDraft {
  stableId?: string;
  description: string;
  provider: string;
  model: string;
  effort: string;
  enabled: boolean;
  useDefaultEffort?: true;
}

/** One selectable model and the efforts it declares. */
export interface ModelOption {
  provider: string;
  model: string;
  /** Display name from the adapter catalogue, when it advertises one. */
  label: string;
  /** Effort ids this exact route declares, in catalogue order. */
  efforts: string[];
  /** Whether those efforts came from a catalogue entry for this model. */
  catalogued: boolean;
}

/** One log row as the Host serves it. */
export type { LogEntry as LogRow } from '../../server/types.ts';

/** Which settings a commit writes. Each logging switch keeps its own retry. */
export type Section = 'judge' | 'rows' | 'logEnabled' | 'logDetails';
export type ModelAuthorization = 'unknown' | 'disabled' | 'invalid' | 'enabled';

/** What the page shows about the judgement key; never its value. */
export interface KeyState {
  /** Staged key text; blank until the reader types one. */
  text: string;
  /** Whether the Host reports a stored key under the reference. */
  configured: boolean;
  /**
   * Whether this page has no credentials channel at all — a non-loopback page
   * is served without the namespace, and a field that cannot be written should
   * say so before the reader types into it.
   */
  unavailable: boolean;
  writing: boolean;
  failed: boolean;
  /** The credentials service's own message for a refused write, or ''. */
  error: string;
}

/** The card's whole state. */
export interface PageState {
  available: boolean;
  writable: boolean;
  /** Whether the model-rewrite switch is on. */
  enabled: boolean;
  /** Whether the log switch is on. */
  logEnabled: boolean;
  logDetails: boolean;
  endpointUrl: string;
  judgeModel: string;
  connectionRevision: number;
  rows: TypeRowDraft[];
  /** Model options read from the Host's allowlist plus the adapter catalogue. */
  models: ModelOption[];
  modelAuthorization: ModelAuthorization;
  /** Whether the Host returned its adapter catalogue. */
  catalogRead: boolean;
  /** Persisted values, for computing dirtiness and reverting. */
  committed: {
    enabled: boolean;
    logEnabled: boolean;
    logDetails: boolean;
    endpointUrl: string;
    judgeModel: string;
    rows: TypeRowDraft[];
  };
  /** Which section a commit is crossing the wire for, or '' when none is. */
  writing: Section | '';
  writeErrors: Partial<Record<Section, string>>;
  /** The judgement key's write-only state. */
  key: KeyState;
  /** Runtime log rows, newest first. */
  log: LogRow[];
  logLoaded: boolean;
  logFailed: boolean;
  logLoading: boolean;
}

export { SETTINGS_NAMESPACE } from '../../enablement.ts';

/** The Host's own allowlist namespace, which the card reads for model options. */
export const ALLOWED_MODELS_NAMESPACE = 'subagent-model-selection-settings';

/** One path-addressed edit, matching the wire shape the form's `mutate` accepts. */
export type SettingsPathOpLike =
  | { op: 'set'; path: string[]; value: unknown }
  | { op: 'unset'; path: string[] };

/** Minimal structural shape of the DSH shared configuration form. */
export interface ConfigFormLike {
  getSnapshot(): {
    status: 'loading' | 'ready' | 'unavailable';
    value?: Record<string, unknown>;
    writable: boolean;
  };
  subscribe(listener: () => void): () => void;
  mutate(ops: readonly SettingsPathOpLike[]): Promise<boolean>;
}

/** The `remote.session` face the model catalogue is read through. */
export interface SessionRemoteLike {
  modelCatalog(): Promise<
    | { ok: true; value: { groups: readonly { id: string; name: string; models: readonly { id: string; name: string; reasoning?: { efforts: readonly { id: string }[] } }[] }[] } }
    | { ok: false; error: { message: string } }
  >;
}

/**
 * The Host runtime operations used by the card.
 *
 * They are plain Fetch calls on this plugin's own routes rather than a Remote
 * namespace: the routes ride Connection's authenticated `/api` transport, which
 * is the same channel the page is already served over.
 */
export interface DispatchRemoteLike {
  log(): Promise<LogRow[]>;
  preview?(task?: string, label?: string): Promise<string | null>;
  probe(): Promise<{ ok: boolean; latencyMs: number; reason?: string }>;
  keyConfigured?(): Promise<boolean>;
  sample?(task: string, label?: string, expectedOrigin?: string): Promise<SampleResult>;
}

/** Decode a response body, treating an unreadable one as absent. */
async function readJson(response: Response): Promise<any> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** The real Host reads, over this plugin's own routes. */
export function createDispatchRemote(): DispatchRemoteLike {
  return {
    async log(): Promise<LogRow[]> {
      const response = await fetch(LOG_ROUTE_PATH);
      if (!response.ok) throw new Error('Log request failed');
      const body = await readJson(response);
      if (body?.ok !== true || !Array.isArray(body.entries)) throw new Error('Invalid log response');
      return body.entries as LogRow[];
    },
    async preview(task = '', label = ''): Promise<string | null> {
      try {
        const response = await fetch(PREVIEW_ROUTE_PATH, task || label ? {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task, label }),
        } : undefined);
        if (!response.ok) return null;
        const body = await readJson(response);
        return typeof body?.preview === 'string' ? body.preview : null;
      } catch {
        return null;
      }
    },
    async probe(): Promise<{ ok: boolean; latencyMs: number; reason?: string }> {
      try {
        const response = await fetch(PROBE_ROUTE_PATH, { method: 'POST' });
        if (!response.ok) return { ok: false, latencyMs: 0, reason: 'unreachable' };
        const body = await readJson(response);
        if (body === null || typeof body !== 'object') return { ok: false, latencyMs: 0, reason: 'unreachable' };
        return {
          ok: body.ok === true,
          latencyMs: typeof body.latencyMs === 'number' ? body.latencyMs : 0,
          ...typeof body.reason === 'string' ? { reason: body.reason } : {},
        };
      } catch {
        return { ok: false, latencyMs: 0, reason: 'unreachable' };
      }
    },
    async keyConfigured(): Promise<boolean> {
      const response = await fetch(KEY_STATUS_ROUTE_PATH);
      if (!response.ok) throw new Error('Credential status request failed');
      return (await readJson(response))?.configured === true;
    },
    async sample(task: string, label = '', expectedOrigin?: string): Promise<SampleResult> {
      const response = await fetch(SAMPLE_ROUTE_PATH, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task, label, expectedOrigin }),
      });
      if (!response.ok) throw new Error('Sample request failed');
      return await readJson(response) ?? { ok: false, reason: 'unreachable' };
    },
  };
}

/**
 * Read one row from a stored document value, tolerating a partial record.
 * @param value - one entry of the stored `rows` array.
 * @returns the row's four text fields, each defaulted to ''.
 */
export function readRow(value: unknown): TypeRowDraft {
  const record = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const text = (key: string): string => (typeof record[key] === 'string' ? (record[key] as string) : '');
  return {
    ...typeof record.stableId === 'string' && record.stableId !== '' ? { stableId: record.stableId } : {},
    description: text('description'),
    provider: text('provider'),
    model: text('model'),
    effort: text('effort'),
    enabled: record.enabled !== false,
    ...(record.useDefaultEffort === true ? { useDefaultEffort: true as const } : {}),
  };
}

/** Compare rule content independently of the ID this installation assigned. */
function ruleContents(value: TypeRowDraft): string {
  const { stableId: _id, ...row } = readRow(value);
  return JSON.stringify(row);
}

/** Match imported rows one by one so unchanged rules retain their stored IDs. */
export function planRowsImport(current: readonly TypeRowDraft[], incoming: readonly TypeRowDraft[], preserveUnlisted: boolean) {
  const byContents = new Map<string, number[]>();
  current.forEach((row, index) => {
    const key = ruleContents(row);
    const positions = byContents.get(key) ?? [];
    positions.push(index);
    byContents.set(key, positions);
  });
  const matched = new Set<number>();
  const added: TypeRowDraft[] = [];
  const rows = incoming.map(row => {
    const index = byContents.get(ruleContents(row))?.shift();
    if (index !== undefined) {
      matched.add(index);
      return current[index];
    }
    const draft = readRow(row);
    added.push(draft);
    return draft;
  });
  const unlisted = current.filter((_, index) => !matched.has(index));
  if (preserveUnlisted) rows.push(...unlisted);
  return { rows, added, unlisted };
}

/**
 * The model and effort of one log row as a single scanned value.
 *
 * The list shows one "choice" cell rather than three, because model and effort
 * are read together — "which route did this child run on". The two are joined
 * with the same middle dot the model menu uses, and a blank field is dropped
 * rather than left as a dangling separator on a fallback row that kept only a
 * partially known inherited route. The provider stays out of the cell: it is
 * the same for nearly every row and is only one hover away in
 * {@link describeChoice}.
 *
 * @param row - the model and effort to join.
 * @returns the joined text, or '' when both are blank.
 */
export function describeModel(row: Pick<LogRow, 'model' | 'effort'>): string {
  return joinRouteParts([row.model, row.effort]);
}

/**
 * The full route of one log row: provider, model and effort.
 *
 * This is what the choice cell's hover bubble carries, so the provider is still
 * one hover away from a reader who needs to know which adapter served the
 * child. Blank fields are dropped by the same rule as {@link describeModel}.
 *
 * @param row - the provider, model and effort to join.
 * @returns the joined text, or '' when all three are blank.
 */
export function describeChoice(row: Pick<LogRow, 'provider' | 'model' | 'effort'>): string {
  return joinRouteParts([row.provider, row.model, row.effort]);
}

/**
 * Join the parts of a route the way both cells above need it.
 *
 * One rule, two callers: a blank part is dropped rather than left as a dangling
 * separator, and the rest are joined with the middle dot the model menu uses.
 *
 * @param parts - the route fields, in display order.
 * @returns the joined text, or '' when every part is blank.
 */
function joinRouteParts(parts: readonly string[]): string {
  return parts
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(' · ');
}

/**
 * Stable identity for one exact provider/model route.
 *
 * The separator is a NUL, which cannot appear in a provider or model id, so the
 * join and the split can never disagree. Both live here rather than at the call
 * sites: encoding and decoding are one concept and must not drift apart.
 *
 * @param provider - provider id.
 * @param model - model id.
 * @returns the composite key.
 */
export function routeKey(provider: string, model: string): string {
  return `${provider}\0${model}`;
}

/**
 * Split a composite route key back into its two ids.
 * @param key - a value produced by {@link routeKey}.
 * @returns the provider and model, both '' when the key is malformed.
 */
export function splitRouteKey(key: string): { provider: string; model: string } {
  const at = key.indexOf('\0');
  if (at < 0) return { provider: '', model: '' };
  return { provider: key.slice(0, at), model: key.slice(at + 1) };
}

/**
 * Pair the Host's allowlist with the adapter catalogue.
 *
 * The allowlist decides which routes may be offered; the catalogue supplies each
 * route's display name and the effort ids it declares. A route the allowlist
 * names but the catalogue no longer advertises is kept, so a stored row never
 * becomes uneditable merely because an adapter went away.
 *
 * @param allowed - the Host's `allowedModels` entries.
 * @param groups - catalogue provider groups.
 * @returns the options to render, in allowlist order.
 */
export function buildModelOptions(
  allowed: readonly { provider?: unknown; model?: unknown }[],
  groups: readonly { id: string; models: readonly { id: string; name: string; reasoning?: { efforts: readonly { id: string }[] } }[] }[],
): ModelOption[] {
  const byRoute = new Map<string, { label: string; efforts: string[] }>();
  for (const group of groups) {
    for (const model of group.models) {
      byRoute.set(routeKey(group.id, model.id), {
        label: model.name,
        efforts: (model.reasoning?.efforts ?? []).map((effort) => effort.id),
      });
    }
  }
  const options: ModelOption[] = [];
  const seen = new Set<string>();
  for (const entry of allowed) {
    const provider = typeof entry?.provider === 'string' ? entry.provider : '';
    const model = typeof entry?.model === 'string' ? entry.model : '';
    if (provider === '' || model === '') continue;
    const key = routeKey(provider, model);
    if (seen.has(key)) continue;
    seen.add(key);
    const found = byRoute.get(key);
    options.push({
      provider,
      model,
      label: found?.label ?? model,
      efforts: found?.efforts ?? [],
      catalogued: found !== undefined,
    });
  }
  return options;
}

/** The three sentences a row can be flagged with. */
export type RowHintKey = 'rows.incomplete' | 'rows.hintNoDescription' | 'rows.hintDuplicateDescription';

/** The page's translator, narrowed to the sentences a row hint can be. */
export type RowHintKeyTranslator = (key: RowHintKey) => string;

/**
 * Everything wrong with one row, as sentences to show under its number.
 *
 * An incomplete route or a blank description leaves the row out of the request.
 * Identical descriptions can make two offered rows hard to distinguish. The
 * list still saves each of these rows as a draft or an editable criterion.
 *
 * @param rows - every row on the page, in page order.
 * @param index - which row to describe.
 * @param t - the page's translator, so each sentence is localized.
 * @returns the sentences, empty when the row has nothing wrong.
 */
export function rowHints(rows: readonly TypeRowDraft[], index: number, t: RowHintKeyTranslator): string[] {
  const row = rows[index];
  if (row === undefined) return [];
  const hints: string[] = [];
  if (!isSelectableRow(row)) hints.push(t('rows.incomplete'));
  const description = row.description.trim();
  if (description === '') {
    hints.push(t('rows.hintNoDescription'));
  } else if (rows.some((other, at) => at !== index && other.description.trim() === description)) {
    hints.push(t('rows.hintDuplicateDescription'));
  }
  return hints;
}

/**
 * The task-type list as plain JSON text, for copying out.
 *
 * The shape is the stored one, with positional numbers and local row IDs left out.
 *
 * @param rows - the rows as they stand on the page.
 * @returns indented JSON text.
 */
export function exportRowsJson(rows: readonly TypeRowDraft[]): string {
  return JSON.stringify(
    // 空白行（读者按了「加一行」还没填）不写进 JSON：它没有内容可带走，写出去
    // 还会让这份文本自己读不回来。
    rows.filter((row) => !isBlankRow(row)).map((row) => ({
      description: row.description,
      provider: row.provider,
      model: row.model,
      effort: row.effort,
      enabled: row.enabled,
      ...(row.useDefaultEffort === true ? { useDefaultEffort: true } : {}),
    })),
    null,
    2,
  );
}

/**
 * Whether a row carries nothing at all.
 * @param row - the row to inspect.
 * @returns true when the row has no text or choice to export.
 */
function isBlankRow(row: TypeRowDraft): boolean {
  return row.useDefaultEffort !== true && [row.description, row.provider, row.model, row.effort]
    .every((field) => field.trim() === '');
}

/** What reading pasted JSON produced. */
export type RowsImport =
  | { ok: true; rows: TypeRowDraft[] }
  /** `error` names the fault; the page turns it into its own sentence. */
  | { ok: false; error: 'json' | 'shape' | 'empty' };

/**
 * Read a pasted task-type list.
 *
 * The text is checked before it can reach the page: it must be one JSON array,
 * every element must be an object, and any text fields must be strings.
 * Unknown fields are ignored so a list copied from a newer version can load.
 *
 * @param text - what the reader pasted.
 * @returns the rows, or the fault that stopped it.
 */
export function parseRowsJson(text: string): RowsImport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'json' };
  }
  if (!Array.isArray(parsed)) return { ok: false, error: 'shape' };
  if (parsed.length === 0) return { ok: false, error: 'empty' };
  const rows: TypeRowDraft[] = [];
  for (const value of parsed) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ok: false, error: 'shape' };
    const record = value as Record<string, unknown>;
    // 字段存在但不是文字，是形状不对；缺字段当作空串，那是合法的残缺记录。
    const wrongType = ['description', 'provider', 'model', 'effort']
      .some((key) => record[key] !== undefined && typeof record[key] !== 'string');
    if (wrongType || (record.enabled !== undefined && typeof record.enabled !== 'boolean') ||
      (record.useDefaultEffort !== undefined && record.useDefaultEffort !== true)) {
      return { ok: false, error: 'shape' };
    }
    const row = readRow(record);
    delete row.stableId;
    // 空白行照收不误、直接跳过：导出会带来这种行，拒收会让这份 JSON 自己读不回来。
    if (isBlankRow(row)) continue;
    rows.push(row);
  }
  if (rows.length === 0) return { ok: false, error: 'empty' };
  return { ok: true, rows };
}

/** The judgement service's connection settings, as the page exports and imports them. */
export interface JudgeConfigDraft {
  endpointUrl: string;
  judgeModel: string;
}

/**
 * The judgement service's connection settings as plain JSON text, for copying out.
 *
 * The key is not part of it: it is write-only, and a copied document that
 * carried a secret would be a secret in a clipboard.
 *
 * @param state - the three settings as the page holds them.
 * @returns indented JSON text.
 */
export function exportJudgeJson(
  state: Pick<PageState, 'endpointUrl' | 'judgeModel'>,
): string {
  return JSON.stringify(
    {
      endpointUrl: state.endpointUrl,
      judgeModel: state.judgeModel,
    },
    null,
    2,
  );
}

/** What reading pasted judgement-service JSON produced. */
export type JudgeImport =
  | { ok: true; value: JudgeConfigDraft }
  /** `error` names the fault; the page turns it into its own sentence. */
  | { ok: false; error: 'json' | 'shape' | 'empty' };

/**
 * Read pasted judgement-service settings.
 *
 * The text is checked before it can reach the page: it must be one JSON object
 * and the two fields must be strings. An unknown field is ignored rather than
 * refused, so a document copied from a newer version still loads what it
 * understands.
 *
 * @param text - what the reader pasted.
 * @returns the settings, or the fault that stopped it.
 */
export function parseJudgeJson(text: string): JudgeImport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'json' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: 'shape' };
  }
  const record = parsed as Record<string, unknown>;
  const wrongType = ['endpointUrl', 'judgeModel']
    .some((key) => record[key] !== undefined && typeof record[key] !== 'string');
  if (wrongType) return { ok: false, error: 'shape' };
  const value: JudgeConfigDraft = {
    endpointUrl: typeof record.endpointUrl === 'string' ? record.endpointUrl : '',
    judgeModel: typeof record.judgeModel === 'string' ? record.judgeModel : '',
  };
  if (value.endpointUrl.trim() === '' && value.judgeModel.trim() === '') {
    return { ok: false, error: 'empty' };
  }
  return { ok: true, value };
}

/** A key nothing is staged for and nothing is known about. */
function emptyKey(): KeyState {
  return {
    text: '', configured: false, unavailable: false,
    writing: false, failed: false, error: '',
  };
}

/**
 * The read/write face of the Host document plus the runtime reads.
 *
 * Every control stages into this store and commits on its own terms, so a
 * half-typed endpoint can never reach a delegation: a field writes when focus
 * leaves it, which is the moment the reader has finished with it. Commits are
 * serialized through one queue, so two controls left in quick succession cannot
 * race the Host's revision fence.
 */
export class DispatchCardStore {
  private state: PageState = {
    available: false,
    writable: false,
    enabled: DEFAULT_ENABLED,
    logEnabled: true,
    logDetails: false,
    endpointUrl: '',
    judgeModel: '',
    connectionRevision: 0,
    rows: [],
    models: [],
    modelAuthorization: 'unknown',
    catalogRead: false,
    committed: {
      enabled: DEFAULT_ENABLED,
      logEnabled: true,
      logDetails: false,
      endpointUrl: '',
      judgeModel: '',
      rows: [],
    },
    writing: '',
    writeErrors: {},
    key: emptyKey(),
    log: [],
    logLoaded: false,
    logFailed: false,
    logLoading: false,
  };

  private listeners = new Set<() => void>();
  /** One commit at a time: a queued write reads the drafts as they stand when it runs. */
  private queue: Promise<void> = Promise.resolve();
  private pendingOps: readonly SettingsPathOpLike[] = [];
  private form: ConfigFormLike | null = null;
  private allowedForm: ConfigFormLike | null = null;
  private modelLoadRevision = 0;
  private logLoadRevision = 0;
  private session: SessionRemoteLike | null = null;
  private remote: DispatchRemoteLike | null = null;
  private credentials: CredentialsRemoteLike | null = null;
  private keyEndpoint = '';
  private keyStatusRevision = 0;
  private offForm: (() => void) | null = null;
  private offAllowed: (() => void) | null = null;
  private translate: (key: string) => string = (key) => key;

  /** Bind the Host services; re-binding detaches the previous subscriptions. */
  attach(options: {
    form: ConfigFormLike | null;
    allowedForm: ConfigFormLike | null;
    session: SessionRemoteLike | null;
    remote: DispatchRemoteLike | null;
    credentials: CredentialsRemoteLike | null;
    t: (key: string) => string;
  }): void {
    this.offForm?.();
    this.offAllowed?.();
    this.form = options.form;
    this.allowedForm = options.allowedForm;
    this.session = options.session;
    this.remote = options.remote;
    this.logLoadRevision++;
    this.credentials = options.credentials;
    this.translate = options.t;
    this.state = {
      ...this.state,
      logLoading: false,
      key: { ...this.state.key, unavailable: options.credentials === null },
    };
    if (this.form !== null) {
      this.offForm = this.form.subscribe(() => this.deriveCommitted());
      this.deriveCommitted();
    }
    if (this.allowedForm !== null) {
      this.offAllowed = this.allowedForm.subscribe(() => void this.loadModels());
    }
    void this.loadModels();
    void this.refreshKeyStatus();
  }

  getState(): PageState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Read the Host's allowlist and the adapter catalogue into the model options. */
  async loadModels(): Promise<void> {
    const revision = ++this.modelLoadRevision;
    const snapshot = this.allowedForm?.getSnapshot();
    const allowedValue = snapshot?.value;
    const allowed = Array.isArray(allowedValue?.allowedModels)
      ? (allowedValue.allowedModels as { provider?: unknown; model?: unknown }[])
      : [];
    const options = buildModelOptions(allowed, []);
    const modelAuthorization = snapshot?.status !== 'ready' || allowedValue === undefined ? 'unknown'
      : allowedValue.enabled !== true ? 'disabled'
        : options.length === 0 || options.length !== allowed.length ? 'invalid' : 'enabled';
    this.state = { ...this.state, models: options, catalogRead: false, modelAuthorization };
    this.notify();
    let groups: readonly { id: string; models: readonly { id: string; name: string; reasoning?: { efforts: readonly { id: string }[] } }[] }[] = [];
    let catalogRead = false;
    if (this.allowedForm !== null && this.session !== null) {
      try {
        const response = await this.session.modelCatalog();
        if (response.ok) {
          groups = response.value.groups;
          catalogRead = true;
        }
      } catch {
        // Handled by the flag below.
      }
    }
    if (revision !== this.modelLoadRevision) return;
    this.state = { ...this.state, models: buildModelOptions(allowed, groups), catalogRead };
    this.notify();
  }

  /** Read the status for the committed address; discard replies for an older address. */
  async refreshKeyStatus(): Promise<void> {
    const revision = ++this.keyStatusRevision;
    const endpoint = this.state.committed.endpointUrl;
    let configured = false;
    try {
      if (judgeOrigin(endpoint) !== undefined) {
        if (this.remote?.keyConfigured !== undefined) configured = await this.remote.keyConfigured();
        else if (this.credentials !== null) {
          const ref = await judgeKeyRef(endpoint);
          if (ref !== undefined) {
            const response = await this.credentials.describe([ref]);
            configured = response.ok && response.value[ref]?.configured === true;
          }
        }
      }
    } catch {
      // An unavailable status is never reported as a stored key.
    }
    if (revision !== this.keyStatusRevision) return;
    this.state = { ...this.state, key: { ...this.state.key, configured } };
    this.notify();
  }

  /**
   * Map the Host's resolved section into committed state and re-seed the drafts.
   *
   * Drafts are held FIELD BY FIELD, against the value this page last saw
   * committed. Holding a whole section instead would make a save write back a
   * field the reader never touched — reverting a change another page made to it —
   * while holding nothing would discard input mid-typing every time the Host
   * publishes.
   */
  private deriveCommitted(notify = true): void {
    const snapshot = this.form?.getSnapshot();
    const value = snapshot?.value;
    if (value === undefined) return;
    const rows = Array.isArray(value.rows) ? (value.rows as unknown[]).map(readRow) : [];
    const committed = {
      enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_ENABLED,
      logEnabled: typeof value.logEnabled === 'boolean' ? value.logEnabled : true,
      logDetails: value.logDetails === true,
      endpointUrl: typeof value.endpointUrl === 'string' ? value.endpointUrl : '',
      judgeModel: typeof value.judgeModel === 'string' ? value.judgeModel : '',
      rows,
    };
    const keyOriginChanged = judgeOrigin(committed.endpointUrl) !== judgeOrigin(this.state.committed.endpointUrl);
    const endpointChanged = committed.endpointUrl !== this.state.committed.endpointUrl
      || committed.judgeModel !== this.state.committed.judgeModel;
    // A reader can switch back to the committed value while its replacement is
    // in flight. Keep that edit through the acknowledgement of the older write.
    const staged = (key: keyof PageState['committed']): boolean => {
      const equal = key === 'rows'
        ? (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)
        : Object.is;
      const current = this.state[key];
      const pending = this.pendingOps.find((op) => op.path[0] === key);
      return !equal(current, this.state.committed[key]) ||
        (pending?.op === 'set' && !equal(current, pending.value));
    };
    this.state = {
      ...this.state,
      available: snapshot?.status === 'ready',
      writable: snapshot?.writable ?? false,
      committed,
      connectionRevision: this.state.connectionRevision + Number(endpointChanged),
      enabled: staged('enabled') ? this.state.enabled : committed.enabled,
      logEnabled: staged('logEnabled') ? this.state.logEnabled : committed.logEnabled,
      logDetails: staged('logDetails') ? this.state.logDetails : committed.logDetails,
      endpointUrl: staged('endpointUrl') ? this.state.endpointUrl : committed.endpointUrl,
      judgeModel: staged('judgeModel') ? this.state.judgeModel : committed.judgeModel,
      rows: staged('rows') ? this.state.rows : committed.rows,
      key: keyOriginChanged ? { ...this.state.key, configured: false } : this.state.key,
    };
    if (notify) this.notify();
    if (keyOriginChanged) void this.refreshKeyStatus();
  }

  /**
   * Stage one edit.
   *
   * A failure stays on screen until a write lands: the value it complains about
   * has not reached the document yet, so clearing it on the first keystroke would
   * say "fixed" while the drafts are still only on this page.
   *
   * @param patch - the state fields this edit changes.
   */
  private stage(patch: Partial<PageState>): void {
    this.state = { ...this.state, ...patch };
    this.notify();
  }

  /** Stage one top-level field; its control commits when focus leaves it. */
  field(key: 'endpointUrl' | 'judgeModel', value: string): void {
    this.stage(key === 'endpointUrl' ? { endpointUrl: value } : { judgeModel: value });
  }

  /** Flip one switch and write it: a switch is one complete decision. */
  toggle(key: 'enabled' | 'logEnabled' | 'logDetails', value: boolean): void {
    this.stage({ [key]: value });
    void this.commit(key === 'enabled' ? 'judge' : key);
  }

  /** Stage the judgement key; its control commits when focus leaves it or on Enter. */
  key(text: string): void {
    this.keyEndpoint = this.state.endpointUrl;
    this.stage({ key: { ...this.state.key, text, failed: false, error: '' } });
  }

  /** Stage one cell of one row; a text cell commits on blur, a menu choice at once. */
  cell(index: number, key: 'description' | 'provider' | 'model' | 'effort', value: string): void {
    if (key === 'effort') {
      this.chooseEffort(index, value);
      return;
    }
    const rows = this.state.rows.map((row, at) => (at === index ? { ...row, [key]: value } : row));
    // Choosing a model drops an effort that model does not declare, so a write can
    // never carry an effort the selected route cannot run.
    this.stage({ rows: key === 'model' ? this.reconcileEffort(rows, index) : rows });
  }

  /** Stage an explicit effort id, an empty draft, or the model default (undefined). */
  chooseEffort(index: number, effort: string | undefined): void {
    const rows = this.state.rows.map((row, at) => at === index
      ? readRow({ ...row, effort: effort ?? '', useDefaultEffort: effort === undefined })
      : row);
    this.stage({ rows });
  }

  /** Drop an effort the freshly selected model does not declare. */
  private reconcileEffort(rows: TypeRowDraft[], index: number): TypeRowDraft[] {
    const row = rows[index];
    if (row === undefined) return rows;
    const efforts = this.effortsFor(row);
    if (efforts !== undefined && row.effort !== '' && !efforts.includes(row.effort)) {
      return rows.map((candidate, at) => (at === index ? { ...candidate, effort: '' } : candidate));
    }
    return rows;
  }

  /** Append an empty row and write it: a new row is a decision like any other. */
  addRow(): void {
    this.stage({ rows: [...this.state.rows, { description: '', provider: '', model: '', effort: '', enabled: true }] });
    void this.commit('rows');
  }

  /**
   * Replace the list with an imported one and write it.
   *
   * The import dialog's own button is the confirmation, so the list it produces
   * is written at once rather than left as a draft the reader has to commit a
   * second time.
   *
   * @param rows - the rows read from the pasted JSON.
   * @param preserveUnlisted - keep existing rules omitted from the import.
   */
  replaceRows(rows: readonly TypeRowDraft[], preserveUnlisted = false): void {
    this.stage({ rows: planRowsImport(this.state.rows, rows, preserveUnlisted).rows });
    void this.commit('rows');
  }

  /**
   * Replace the judgement service's connection settings with an imported set and
   * write them.
   *
   * The import dialog's own button is the confirmation, so the settings it
   * produces are written at once rather than left as a draft.
   *
   * @param draft - the settings read from the pasted JSON.
   */
  replaceJudgeConfig(draft: JudgeConfigDraft): void {
    this.stage({
      endpointUrl: draft.endpointUrl,
      judgeModel: draft.judgeModel,
    });
    void this.commit('judge');
  }

  toggleRow(index: number, enabled: boolean): void {
    this.stage({ rows: this.state.rows.map((row, at) => at === index ? { ...row, enabled } : row) });
    void this.commit('rows');
  }

  moveRow(from: number, to: number): void {
    if (from === to || from < 0 || to < 0 || from >= this.state.rows.length || to >= this.state.rows.length) return;
    const rows = [...this.state.rows];
    const [moved] = rows.splice(from, 1);
    rows.splice(to, 0, moved);
    this.stage({ rows });
    void this.commit('rows');
  }

  /** Delete one row and write the rest; the remaining rows renumber themselves. */
  removeRow(index: number): void {
    this.stage({ rows: this.state.rows.filter((_row, at) => at !== index) });
    void this.commit('rows');
  }

  /**
   * Write one section's staged edits as one batch.
   *
   * The card queues commits so each one reads the latest drafts and committed
   * values after the previous commit settles. The shared form orders these
   * writes with the session menu's writes and supplies their revision fences.
   *
   * The judgement section also writes a typed key, so leaving the key field and
   * leaving the endpoint field are one kind of gesture. The type rows are written
   * whole rather than diffed: the array is one value, and a positional number is
   * derived from it, so a partial write could momentarily renumber the list under
   * a reader mid-write.
   *
   * @param section - which section's drafts to write.
   * @returns settlement after the write, whether it landed or not.
   */
  commit(section: Section): Promise<void> {
    this.queue = this.queue.then(() => this.write(section)).catch(() => {
      this.pendingOps = [];
      this.state = { ...this.state, writing: '', writeErrors: {
        ...this.state.writeErrors, [section]: this.translate('write.invalid'),
      } };
      this.notify();
    });
    return this.queue;
  }

  /** Queue text drafts before leaving. Logging switches already queue their own writes. */
  flush(): Promise<void> {
    void this.commit('judge');
    return this.commit('rows');
  }

  /**
   * The write itself, run from the queue.
   * @param section - which section's drafts to write.
   */
  private async write(section: Section): Promise<void> {
    const form = this.form;
    if (form === null || !this.state.writable) return;

    const ops: SettingsPathOpLike[] = [];
    if (section === 'judge') {
      if (this.state.endpointUrl !== this.state.committed.endpointUrl) {
        ops.push({ op: 'set', path: ['endpointUrl'], value: this.state.endpointUrl });
      }
      if (this.state.judgeModel !== this.state.committed.judgeModel) {
        ops.push({ op: 'set', path: ['judgeModel'], value: this.state.judgeModel });
      }
      if (this.state.enabled !== this.state.committed.enabled) {
        ops.push({ op: 'set', path: ['enabled'], value: this.state.enabled });
      }
    } else if (section === 'rows') {
      if (JSON.stringify(this.state.rows) !== JSON.stringify(this.state.committed.rows)) {
        const rows = this.state.rows.map((row) => readRow({ ...row, stableId: row.stableId || crypto.randomUUID() }));
        this.state = { ...this.state, rows };
        ops.push({ op: 'set', path: ['rows'], value: rows });
      }
    } else if (this.state[section] !== this.state.committed[section]) {
      ops.push({ op: 'set', path: [section], value: this.state[section] });
    }

    const rawKey = section === 'judge' ? this.state.key.text : '';
    const typedKey = rawKey.trim();
    const keyEndpoint = this.keyEndpoint;
    if (ops.length === 0 && typedKey === '') {
      // Nothing is left to write: the drafts match the document again, so a
      // failure about this section is no longer the current fact.
      if (this.state.writeErrors[section] !== undefined) {
        const errors = { ...this.state.writeErrors };
        delete errors[section];
        this.state = { ...this.state, writeErrors: errors };
        this.notify();
      }
      return;
    }

    this.pendingOps = ops;
    this.state = { ...this.state, writing: section };
    this.notify();

    // The key goes first: a document write the Host refuses leaves the key in
    // place, while a key that landed with a refused endpoint is still a landed
    // key. Either way the reader is told which part did not take.
    let failure = '';
    let keyFailed = false;
    if (typedKey !== '') {
      const result = await this.writeKey(keyEndpoint, rawKey);
      if (!result.ok) {
        failure = result.error;
        keyFailed = true;
      }
    }
    if (failure === '' && ops.length > 0) {
      try {
        const landed = await form.mutate(ops);
        // `false` is a refusal, not a rejection: the Host answered and did not
        // accept, so reporting success here would show a saved page over a
        // document that still holds the old value.
        if (!landed) failure = this.translate('write.refused');
      } catch (error) {
        // The Host's own words, not a generic phrase: a rejected write is the one
        // place the reader needs to know WHAT the Host objected to.
        failure = error instanceof Error && error.message !== '' ? error.message : this.translate('write.invalid');
      }
    }
    // A form can publish its acknowledgement only through getSnapshot(). Read
    // it once with the pending values in place before clearing the write.
    if (failure === '') this.deriveCommitted(false);
    this.pendingOps = [];
    // A key failure is already on the key row; repeating it at the section's foot
    // would say the same sentence twice.
    const writeErrors = { ...this.state.writeErrors };
    if (failure === '') delete writeErrors[section];
    else if (!keyFailed) writeErrors[section] = failure;
    this.state = { ...this.state, writing: '', writeErrors };
    this.notify();
  }

  /**
   * Write one judgement key through the credentials service.
   *
   * The service resolves with `{ ok: false }` rather than rejecting when it
   * refuses a write, so that result decides the outcome. The key value is handed
   * straight to the service and is never copied into the page state.
   *
   * @param endpoint - the address in the form when the key was typed.
   * @param rawKey - the staged, still non-empty key text.
   * @returns whether the write landed, and the message when it did not.
   */
  private async writeKey(endpoint: string, rawKey: string): Promise<{ ok: boolean; error: string }> {
    const credentials = this.credentials;
    this.state = { ...this.state, key: { ...this.state.key, writing: true } };
    this.notify();
    try {
      if (credentials === null) throw new Error(this.translate('key.unavailable'));
      const ref = await judgeKeyRef(endpoint);
      if (ref === undefined) throw new Error(this.translate('key.endpointRequired'));
      const response = await credentials.set(ref, rawKey.trim());
      if (!response.ok) {
        const error = response.error.message || this.translate('key.writeFailed');
        this.state = { ...this.state, key: { ...this.state.key, writing: false, failed: true, error } };
        return { ok: false, error };
      }
      this.state = {
        ...this.state,
        connectionRevision: this.state.connectionRevision + 1,
        key: {
          ...this.state.key, writing: false, failed: false, error: '',
          text: this.state.key.text === rawKey && this.keyEndpoint === endpoint ? '' : this.state.key.text,
        },
      };
      await this.refreshKeyStatus();
      return { ok: true, error: '' };
    } catch (error) {
      const message = error instanceof Error && error.message !== '' ? error.message : this.translate('key.writeFailed');
      this.state = { ...this.state, key: { ...this.state.key, writing: false, failed: true, error: message } };
      return { ok: false, error: message };
    }
  }

  /** Read the runtime log from the Host. */
  async refreshLog(): Promise<void> {
    if (this.state.logLoading) return;
    const remote = this.remote;
    if (remote === null) {
      this.state = { ...this.state, logLoaded: true, logFailed: true };
      this.notify();
      return;
    }
    const revision = ++this.logLoadRevision;
    this.state = { ...this.state, logLoading: true };
    this.notify();
    try {
      const entries = await remote.log();
      if (revision !== this.logLoadRevision) return;
      this.state = { ...this.state, log: entries, logLoaded: true, logFailed: false, logLoading: false };
    } catch {
      if (revision !== this.logLoadRevision) return;
      this.state = { ...this.state, logLoaded: true, logFailed: true, logLoading: false };
    }
    this.notify();
  }

  /** Read the exact prompt a judgement would send. */
  async preview(task = '', label = ''): Promise<string | null> {
    try {
      return await this.remote?.preview?.(task, label) ?? null;
    } catch {
      return null;
    }
  }

  /** Test the judge endpoint against the committed settings. */
  async probe(): Promise<{ ok: boolean; latencyMs: number; reason?: string }> {
    if (this.remote === null) return { ok: false, latencyMs: 0, reason: 'unreachable' };
    try {
      return await this.remote.probe();
    } catch {
      return { ok: false, latencyMs: 0, reason: 'unreachable' };
    }
  }

  async sample(task: string, label = '', expectedOrigin?: string): Promise<SampleResult> {
    try {
      return await this.remote?.sample?.(task, label, expectedOrigin) ?? { ok: false, reason: 'unreachable' };
    } catch {
      return { ok: false, reason: 'unreachable' };
    }
  }

  /** The declared effort ids, or undefined when this model's metadata is unavailable. */
  effortsFor(row: TypeRowDraft): string[] | undefined {
    const option = this.state.models.find(
      (candidate) => candidate.provider === row.provider && candidate.model === row.model,
    );
    return option?.catalogued === true ? option.efforts : undefined;
  }

  /** Whether one row will be offered to the judge (the server's own rule). */
  rowUsable(row: TypeRowDraft): boolean {
    return isOfferedRow(row);
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {}
    }
  }
}

export const dispatchCardStore = new DispatchCardStore();
