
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

export interface TypeRowDraft {
  stableId?: string;
  description: string;
  provider: string;
  model: string;
  effort: string;
  enabled: boolean;
  useDefaultEffort?: true;
}

export interface ModelOption {
  provider: string;
  model: string;
  label: string;
  efforts: string[];
  catalogued: boolean;
}

export type { LogEntry as LogRow } from '../../server/types.ts';

export type Section = 'judge' | 'rows' | 'logEnabled' | 'logDetails';
export type ModelAuthorization = 'unknown' | 'disabled' | 'invalid' | 'enabled';

export interface KeyState {
  text: string;
  configured: boolean;
  unavailable: boolean;
  writing: boolean;
  failed: boolean;
  error: string;
}

export interface PageState {
  available: boolean;
  writable: boolean;
  enabled: boolean;
  logEnabled: boolean;
  logDetails: boolean;
  endpointUrl: string;
  judgeModel: string;
  connectionRevision: number;
  rows: TypeRowDraft[];
  models: ModelOption[];
  modelAuthorization: ModelAuthorization;
  catalogRead: boolean;
  committed: {
    enabled: boolean;
    logEnabled: boolean;
    logDetails: boolean;
    endpointUrl: string;
    judgeModel: string;
    rows: TypeRowDraft[];
  };
  writing: Section | '';
  writeErrors: Partial<Record<Section, string>>;
  key: KeyState;
  log: LogRow[];
  logLoaded: boolean;
  logFailed: boolean;
  logLoading: boolean;
}

export { SETTINGS_NAMESPACE } from '../../enablement.ts';

export const ALLOWED_MODELS_NAMESPACE = 'subagent-model-selection-settings';

export type SettingsPathOpLike =
  | { op: 'set'; path: string[]; value: unknown }
  | { op: 'unset'; path: string[] };

export interface ConfigFormLike {
  getSnapshot(): {
    status: 'loading' | 'ready' | 'unavailable';
    value?: Record<string, unknown>;
    writable: boolean;
  };
  subscribe(listener: () => void): () => void;
  mutate(ops: readonly SettingsPathOpLike[]): Promise<boolean>;
}

export interface SessionRemoteLike {
  modelCatalog(): Promise<
    | { ok: true; value: { groups: readonly { id: string; name: string; models: readonly { id: string; name: string; reasoning?: { efforts: readonly { id: string }[] } }[] }[] } }
    | { ok: false; error: { message: string } }
  >;
}

export interface DispatchRemoteLike {
  log(): Promise<LogRow[]>;
  preview?(task?: string, label?: string): Promise<string | null>;
  probe(): Promise<{ ok: boolean; latencyMs: number; reason?: string }>;
  keyConfigured?(): Promise<boolean>;
  sample?(task: string, label?: string, expectedOrigin?: string): Promise<SampleResult>;
}

async function readJson(response: Response): Promise<any> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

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

function ruleContents(value: TypeRowDraft): string {
  const { stableId: _id, ...row } = readRow(value);
  return JSON.stringify(row);
}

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

export function describeModel(row: Pick<LogRow, 'model' | 'effort'>): string {
  return joinRouteParts([row.model, row.effort]);
}

export function describeChoice(row: Pick<LogRow, 'provider' | 'model' | 'effort'>): string {
  return joinRouteParts([row.provider, row.model, row.effort]);
}

function joinRouteParts(parts: readonly string[]): string {
  return parts
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join(' · ');
}

export function routeKey(provider: string, model: string): string {
  return `${provider}\0${model}`;
}

export function splitRouteKey(key: string): { provider: string; model: string } {
  const at = key.indexOf('\0');
  if (at < 0) return { provider: '', model: '' };
  return { provider: key.slice(0, at), model: key.slice(at + 1) };
}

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

export type RowHintKey = 'rows.incomplete' | 'rows.hintNoDescription' | 'rows.hintDuplicateDescription';

export type RowHintKeyTranslator = (key: RowHintKey) => string;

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

export function exportRowsJson(rows: readonly TypeRowDraft[]): string {
  return JSON.stringify(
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

function isBlankRow(row: TypeRowDraft): boolean {
  return row.useDefaultEffort !== true && [row.description, row.provider, row.model, row.effort]
    .every((field) => field.trim() === '');
}

export type RowsImport =
  | { ok: true; rows: TypeRowDraft[] }
  | { ok: false; error: 'json' | 'shape' | 'empty' };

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
    const wrongType = ['description', 'provider', 'model', 'effort']
      .some((key) => record[key] !== undefined && typeof record[key] !== 'string');
    if (wrongType || (record.enabled !== undefined && typeof record.enabled !== 'boolean') ||
      (record.useDefaultEffort !== undefined && record.useDefaultEffort !== true)) {
      return { ok: false, error: 'shape' };
    }
    const row = readRow(record);
    delete row.stableId;
    if (isBlankRow(row)) continue;
    rows.push(row);
  }
  if (rows.length === 0) return { ok: false, error: 'empty' };
  return { ok: true, rows };
}

export interface JudgeConfigDraft {
  endpointUrl: string;
  judgeModel: string;
}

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

export type JudgeImport =
  | { ok: true; value: JudgeConfigDraft }
  | { ok: false; error: 'json' | 'shape' | 'empty' };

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

function emptyKey(): KeyState {
  return {
    text: '', configured: false, unavailable: false,
    writing: false, failed: false, error: '',
  };
}

export class DispatchCardStore {
  private state: PageState = {
    available: false,
    writable: false,
    enabled: DEFAULT_ENABLED,
    logEnabled: true,
    logDetails: true,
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
      logDetails: true,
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
      }
    }
    if (revision !== this.modelLoadRevision) return;
    this.state = { ...this.state, models: buildModelOptions(allowed, groups), catalogRead };
    this.notify();
  }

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
    }
    if (revision !== this.keyStatusRevision) return;
    this.state = { ...this.state, key: { ...this.state.key, configured } };
    this.notify();
  }

  private deriveCommitted(notify = true): void {
    const snapshot = this.form?.getSnapshot();
    const value = snapshot?.value;
    if (value === undefined) return;
    const rows = Array.isArray(value.rows) ? (value.rows as unknown[]).map(readRow) : [];
    const committed = {
      enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_ENABLED,
      logEnabled: typeof value.logEnabled === 'boolean' ? value.logEnabled : true,
      logDetails: value.logDetails !== false,
      endpointUrl: typeof value.endpointUrl === 'string' ? value.endpointUrl : '',
      judgeModel: typeof value.judgeModel === 'string' ? value.judgeModel : '',
      rows,
    };
    const keyOriginChanged = judgeOrigin(committed.endpointUrl) !== judgeOrigin(this.state.committed.endpointUrl);
    const endpointChanged = committed.endpointUrl !== this.state.committed.endpointUrl
      || committed.judgeModel !== this.state.committed.judgeModel;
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

  private stage(patch: Partial<PageState>): void {
    this.state = { ...this.state, ...patch };
    this.notify();
  }

  field(key: 'endpointUrl' | 'judgeModel', value: string): void {
    this.stage(key === 'endpointUrl' ? { endpointUrl: value } : { judgeModel: value });
  }

  toggle(key: 'enabled' | 'logEnabled' | 'logDetails', value: boolean): void {
    this.stage({ [key]: value });
    void this.commit(key === 'enabled' ? 'judge' : key);
  }

  key(text: string): void {
    this.keyEndpoint = this.state.endpointUrl;
    this.stage({ key: { ...this.state.key, text, failed: false, error: '' } });
  }

  cell(index: number, key: 'description' | 'provider' | 'model' | 'effort', value: string): void {
    if (key === 'effort') {
      this.chooseEffort(index, value);
      return;
    }
    const rows = this.state.rows.map((row, at) => (at === index ? { ...row, [key]: value } : row));
    this.stage({ rows: key === 'model' ? this.reconcileEffort(rows, index) : rows });
  }

  chooseEffort(index: number, effort: string | undefined): void {
    const rows = this.state.rows.map((row, at) => at === index
      ? readRow({ ...row, effort: effort ?? '', useDefaultEffort: effort === undefined })
      : row);
    this.stage({ rows });
  }

  private reconcileEffort(rows: TypeRowDraft[], index: number): TypeRowDraft[] {
    const row = rows[index];
    if (row === undefined) return rows;
    const efforts = this.effortsFor(row);
    if (efforts !== undefined && row.effort !== '' && !efforts.includes(row.effort)) {
      return rows.map((candidate, at) => (at === index ? { ...candidate, effort: '' } : candidate));
    }
    return rows;
  }

  addRow(): void {
    this.stage({ rows: [...this.state.rows, { description: '', provider: '', model: '', effort: '', enabled: true }] });
    void this.commit('rows');
  }

  replaceRows(rows: readonly TypeRowDraft[], preserveUnlisted = false): void {
    this.stage({ rows: planRowsImport(this.state.rows, rows, preserveUnlisted).rows });
    void this.commit('rows');
  }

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

  removeRow(index: number): void {
    this.stage({ rows: this.state.rows.filter((_row, at) => at !== index) });
    void this.commit('rows');
  }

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

  flush(): Promise<void> {
    void this.commit('judge');
    return this.commit('rows');
  }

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
        if (!landed) failure = this.translate('write.refused');
      } catch (error) {
        failure = error instanceof Error && error.message !== '' ? error.message : this.translate('write.invalid');
      }
    }
    if (failure === '') this.deriveCommitted(false);
    this.pendingOps = [];
    const writeErrors = { ...this.state.writeErrors };
    if (failure === '') delete writeErrors[section];
    else if (!keyFailed) writeErrors[section] = failure;
    this.state = { ...this.state, writing: '', writeErrors };
    this.notify();
  }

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

  async preview(task = '', label = ''): Promise<string | null> {
    try {
      return await this.remote?.preview?.(task, label) ?? null;
    } catch {
      return null;
    }
  }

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

  effortsFor(row: TypeRowDraft): string[] | undefined {
    const option = this.state.models.find(
      (candidate) => candidate.provider === row.provider && candidate.model === row.model,
    );
    return option?.catalogued === true ? option.efforts : undefined;
  }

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
