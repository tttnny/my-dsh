import type { ClientRemote } from '@deepseek-ai/dsh-api-remotes/client';
import type { ModelProviderGroup } from '@deepseek-ai/dsh-api-settings-controller/types';
import { DEFAULT_ENABLED, type SessionChoice } from '../../enablement.ts';
import {
  DEFAULT_FORCE_ROUTE, DEFAULT_TAKEOVER_MODE, LOG_ROUTE_PATH, PROBE_ROUTE_PATH,
  resolveTakeoverSettings,
  type LogResult, type TakeoverMode,
} from '../../contract.ts';
import { DESCRIPTION_MAX_CHARS, isOfferedRow, isSelectableRow } from '../../server/judge-prompt.ts';
import type { LogEntry as LogRow } from '../../server/types.ts';
import { judgeKeyRef, judgeOrigin, type CredentialsRemoteLike } from '../../server/credentials.ts';
import {
  defaultPstackRoles, normalizePstackRoles, PSTACK_ROLES, type PstackRoleTable, type PstackSeat,
} from '../../pstack/roles.ts';

export type { CredentialsRemoteLike };

export interface TypeRowDraft {
  stableId?: string;
  description: string;
  provider: string;
  model: string;
  effort: string;
  enabled: boolean;
  useDefaultEffort?: true;
}

export interface FixedRouteDraft {
  provider: string;
  model: string;
  effort: string;
  useDefaultEffort?: true;
}

export interface ModelOption {
  provider: string;
  providerName: string;
  model: string;
  label: string;
  efforts: string[];
  effortLabels: Record<string, string>;
}

export type { LogEntry as LogRow } from '../../server/types.ts';

export type Section = 'judge' | 'rows' | 'takeoverMode' | 'defaultChoice' | 'forceRoute' | 'fixedRoute' | 'logEnabled' | 'logDetails';

export interface KeyState {
  text: string;
  configured: boolean;
  unavailable: boolean;
  writing: boolean;
  failed: boolean;
  error: string;
  originChanged: boolean;
}

export interface PstackPageState {
  available: boolean;
  configError?: string;
  configStatus: 'loading' | 'ready' | 'unavailable' | 'error';
  writable: boolean;
  roles: PstackRoleTable;
  draft: PstackRoleTable;
  dirty: boolean;
  saved: boolean;
  models: ModelOption[];
  catalogStatus: 'loading' | 'ready' | 'unavailable';
  saving: boolean;
  saveError: '' | 'rejected' | 'invalid';
}

export interface PageState {
  available: boolean;
  configError?: string;
  configStatus: 'loading' | 'ready' | 'unavailable' | 'error';
  writable: boolean;
  enabled: boolean;
  takeoverMode: TakeoverMode;
  forceRoute: boolean;
  logEnabled: boolean;
  logDetails: boolean;
  endpointUrl: string;
  judgeModel: string;
  fixedRoute: FixedRouteDraft;
  connectionRevision: number;
  rows: TypeRowDraft[];
  models: ModelOption[];
  catalogStatus: 'loading' | 'ready' | 'unavailable';
  committed: {
    enabled: boolean;
    takeoverMode: TakeoverMode;
    forceRoute: boolean;
    logEnabled: boolean;
    logDetails: boolean;
    endpointUrl: string;
    judgeModel: string;
    fixedRoute: FixedRouteDraft;
    rows: TypeRowDraft[];
  };
  writing: Section | '';
  writeErrors: Partial<Record<Section, string>>;
  key: KeyState;
  log: LogRow[];
  logRecovered: boolean;
  logLoaded: boolean;
  logFailed: boolean;
  logLoading: boolean;
  pstackRoles: PstackRoleTable;
  pstackDraft: PstackRoleTable;
  pstackDirty: boolean;
  pstackSaved: boolean;
  pstackSaving: boolean;
  pstackSaveError: '' | 'rejected' | 'invalid';
}

export { SETTINGS_NAMESPACE } from '../../enablement.ts';

export type SettingsPathOpLike =
  | { op: 'set'; path: string[]; value: unknown }
  | { op: 'unset'; path: string[] };

export interface ConfigFormLike {
  getSnapshot(): {
    status: 'loading' | 'ready' | 'unavailable' | 'error';
    error?: string;
    value?: Record<string, unknown>;
    writable: boolean;
  };
  subscribe(listener: () => void): () => void;
  mutate(ops: readonly SettingsPathOpLike[]): Promise<boolean>;
}

export type ModelsRemoteLike = Pick<ClientRemote['models'], 'catalog'>;

export interface DispatchRemoteLike {
  log(): Promise<LogResult>;
  probe(): Promise<{ ok: boolean; latencyMs: number; reason?: string; httpStatus?: number }>;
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
    async log() {
      const response = await fetch(LOG_ROUTE_PATH);
      if (!response.ok) throw new Error('Log request failed');
      const body = await readJson(response);
      if (body?.ok !== true || !Array.isArray(body.entries)) throw new Error('Invalid log response');
      return { entries: body.entries as LogRow[], recovered: body.recovered === true };
    },
    async probe() {
      try {
        const response = await fetch(PROBE_ROUTE_PATH, { method: 'POST' });
        if (!response.ok) return { ok: false, latencyMs: 0, reason: 'unreachable' };
        const body = await readJson(response);
        if (body === null || typeof body !== 'object') return { ok: false, latencyMs: 0, reason: 'unreachable' };
        return {
          ok: body.ok === true,
          latencyMs: typeof body.latencyMs === 'number' ? body.latencyMs : 0,
          ...typeof body.reason === 'string' ? { reason: body.reason } : {},
          ...Number.isInteger(body.httpStatus) && body.httpStatus >= 100 && body.httpStatus <= 599
            ? { httpStatus: body.httpStatus } : {},
        };
      } catch {
        return { ok: false, latencyMs: 0, reason: 'unreachable' };
      }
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

export function readFixedRoute(value: unknown): FixedRouteDraft {
  const record = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const text = (key: string): string => (typeof record[key] === 'string' ? (record[key] as string).trim() : '');
  return {
    provider: text('provider'),
    model: text('model'),
    effort: text('effort'),
    ...(record.useDefaultEffort === true ? { useDefaultEffort: true as const } : {}),
  };
}

export function emptyFixedRoute(): FixedRouteDraft {
  return { provider: '', model: '', effort: '' };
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

export function routeKey(provider: string, model: string): string {
  return `${provider}\0${model}`;
}

export function splitRouteKey(key: string): { provider: string; model: string } {
  const at = key.indexOf('\0');
  if (at < 0) return { provider: '', model: '' };
  return { provider: key.slice(0, at), model: key.slice(at + 1) };
}

export function buildModelOptions(groups: readonly ModelProviderGroup[]): ModelOption[] {
  const byRoute = new Map<string, ModelOption>();
  for (const group of groups) {
    for (const model of group.models) {
      const efforts = model.reasoning?.efforts ?? [];
      byRoute.set(routeKey(group.id, model.id), {
        provider: group.id,
        providerName: group.name || group.id,
        model: model.id,
        label: model.name || model.id,
        efforts: efforts.map((effort) => effort.id),
        effortLabels: Object.fromEntries(efforts.map((effort) => [effort.id, effort.name || effort.id])),
      });
    }
  }
  return [...byRoute.values()];
}

export function pstackSeatSaved(seat: PstackSeat, saved: PstackRoleTable): boolean {
  if (seat.inherit) return true;
  return PSTACK_ROLES.some(role => saved[role.id].some(item => !item.inherit
    && item.provider === seat.provider && item.model === seat.model && item.effort === seat.effort));
}

type ModelCatalogState = Pick<PageState, 'models' | 'catalogStatus'>;

type ModelSelectionDraft = Pick<TypeRowDraft, 'provider' | 'model' | 'effort' | 'useDefaultEffort'>;

export type RuleModelProblem = 'model-unavailable' | 'effort-not-supported';

export function readModelSelection(state: ModelCatalogState, selection: ModelSelectionDraft) {
  const provider = selection.provider.trim();
  const model = selection.model.trim();
  const effort = selection.effort.trim();
  const modelChosen = provider !== '' && model !== '';
  const effortChosen = selection.useDefaultEffort === true || effort !== '';
  const option = state.models.find((item) => item.provider === provider && item.model === model);
  const efforts = option?.efforts;
  let problem: RuleModelProblem | undefined;
  if (modelChosen && state.catalogStatus === 'ready' && option === undefined) {
    problem = 'model-unavailable';
  } else if (selection.useDefaultEffort !== true && effort !== '' && efforts !== undefined && !efforts.includes(effort)) {
    problem = 'effort-not-supported';
  }
  return { provider, model, effort, modelChosen, effortChosen, option, efforts, problem };
}

export function ruleModelProblem(state: ModelCatalogState, row: TypeRowDraft): RuleModelProblem | undefined {
  return readModelSelection(state, row).problem;
}

export function fixedModelProblem(state: ModelCatalogState, route: FixedRouteDraft): RuleModelProblem | undefined {
  return readModelSelection(state, route).problem;
}

export type RowHintKey = 'rows.incomplete' | 'rows.hintNoDescription' | 'rows.hintDuplicateDescription'
  | 'rows.hintNoModel' | 'rows.hintNoEffort' | 'rows.hintModelUnavailable' | 'rows.hintModelUnavailableSkipped' | 'rows.hintEffortUnavailable'
  | 'rows.hintDescriptionTooLong';

export type RowHintKeyTranslator = (key: RowHintKey) => string;

export function rowHints(
  rows: readonly TypeRowDraft[], index: number, t: RowHintKeyTranslator, catalog?: ModelCatalogState,
): string[] {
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
  if (Array.from(row.description).length > DESCRIPTION_MAX_CHARS) hints.push(t('rows.hintDescriptionTooLong'));
  if (row.provider.trim() === '' || row.model.trim() === '') hints.push(t('rows.hintNoModel'));
  if (row.useDefaultEffort !== true && row.effort.trim() === '') hints.push(t('rows.hintNoEffort'));
  if (catalog !== undefined) {
    const problem = readModelSelection(catalog, row).problem;
    if (problem === 'model-unavailable') hints.push(t('rows.hintModelUnavailableSkipped'));
    if (problem === 'effort-not-supported') hints.push(t('rows.hintEffortUnavailable'));
  }
  return hints;
}

export function exportRowsJson(rows: readonly TypeRowDraft[]): string {
  return JSON.stringify(
    rows.filter((row) => !isBlankRow(row)).map((row) => ({
      description: row.description,
      provider: row.provider,
      model: row.model,
      effort: row.useDefaultEffort === true ? '' : row.effort,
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
    writing: false, failed: false, error: '', originChanged: false,
  };
}

function initialState(): PageState {
  return {
    available: false,
    configStatus: 'loading',
    writable: false,
    enabled: DEFAULT_ENABLED,
    takeoverMode: DEFAULT_TAKEOVER_MODE,
    forceRoute: DEFAULT_FORCE_ROUTE,
    logEnabled: true,
    logDetails: true,
    endpointUrl: '',
    judgeModel: '',
    fixedRoute: emptyFixedRoute(),
    connectionRevision: 0,
    rows: [],
    models: [],
    catalogStatus: 'loading',
    committed: {
      enabled: DEFAULT_ENABLED,
      takeoverMode: DEFAULT_TAKEOVER_MODE,
      forceRoute: DEFAULT_FORCE_ROUTE,
      logEnabled: true,
      logDetails: true,
      endpointUrl: '',
      judgeModel: '',
      fixedRoute: emptyFixedRoute(),
      rows: [],
    },
    writing: '',
    writeErrors: {},
    key: emptyKey(),
    log: [],
    logRecovered: false,
    logLoaded: false,
    logFailed: false,
    logLoading: false,
    pstackRoles: defaultPstackRoles(),
    pstackDraft: defaultPstackRoles(),
    pstackDirty: false,
    pstackSaved: false,
    pstackSaving: false,
    pstackSaveError: '',
  };
}

export function pstackPageState(state: PageState): PstackPageState {
  return {
    available: state.available,
    configError: state.configError,
    configStatus: state.configStatus,
    writable: state.available && state.writable,
    roles: state.pstackRoles,
    draft: state.pstackDraft,
    dirty: state.pstackDirty,
    saved: state.pstackSaved,
    models: state.models,
    catalogStatus: state.catalogStatus,
    saving: state.pstackSaving,
    saveError: state.pstackSaveError,
  };
}

export class DispatchCardStore {
  private state: PageState = initialState();

  private listeners = new Set<() => void>();
  private activeWrites = new Map<number, { section: Section; ops: SettingsPathOpLike[] }>();
  private nextWriteId = 0;
  private form: ConfigFormLike | null = null;
  private generation = 0;
  private modelLoadRevision = 0;
  private logLoadRevision = 0;
  private logRefreshing = false;
  private models: ModelsRemoteLike | null = null;
  private remote: DispatchRemoteLike | null = null;
  private credentials: CredentialsRemoteLike | null = null;
  private keyInputOrigin: string | undefined = undefined;
  private keyStatusRevision = 0;
  private offForm: (() => void) | null = null;
  private translate: (key: string) => string = (key) => key;

  private get pendingOps(): SettingsPathOpLike[] {
    return [...this.activeWrites.values()].flatMap((entry) => entry.ops);
  }

  attach(options: {
    form: ConfigFormLike | null;
    models: ModelsRemoteLike | null;
    remote: DispatchRemoteLike | null;
    credentials: CredentialsRemoteLike | null;
    t: (key: string) => string;
  }): void {
    this.offForm?.();
    this.offForm = null;
    this.generation++;
    this.form = options.form;
    this.models = options.models;
    this.modelLoadRevision++;
    this.remote = options.remote;
    this.logLoadRevision++;
    this.logRefreshing = false;
    this.credentials = options.credentials;
    this.translate = options.t;
    this.keyInputOrigin = undefined;
    this.activeWrites.clear();
    this.state = initialState();
    this.state = { ...this.state, key: { ...this.state.key, unavailable: options.credentials === null } };
    if (this.form !== null) {
      this.offForm = this.form.subscribe(() => this.deriveCommitted());
      this.deriveCommitted();
    }
    void this.refreshKeyStatus();
  }

  detach(): void {
    this.generation++;
    this.offForm?.();
    this.offForm = null;
    this.form = null;
    this.models = null;
    this.remote = null;
    this.credentials = null;
    this.translate = (key) => key;
    this.modelLoadRevision++;
    this.logLoadRevision++;
    this.logRefreshing = false;
    this.keyStatusRevision++;
    this.keyInputOrigin = undefined;
    this.activeWrites.clear();
    this.listeners.clear();
    this.state = initialState();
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
    this.stage({ catalogStatus: 'loading' });
    let groups: readonly ModelProviderGroup[] | undefined;
    try {
      const response = await this.models?.catalog();
      if (response?.ok) groups = response.value.groups;
    } catch {
    }
    if (revision !== this.modelLoadRevision) return;
    this.stage(groups === undefined
      ? { catalogStatus: 'unavailable' }
      : { catalogStatus: 'ready', models: buildModelOptions(groups) });
  }

  async refreshKeyStatus(): Promise<void> {
    const revision = ++this.keyStatusRevision;
    const endpoint = this.state.committed.endpointUrl;
    let configured = false;
    try {
      if (judgeOrigin(endpoint) !== undefined && this.credentials !== null) {
        const ref = await judgeKeyRef(endpoint);
        if (ref !== undefined) {
          const response = await this.credentials.describe([ref]);
          configured = response.ok && response.value[ref]?.configured === true;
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
    if (value === undefined) {
      const status = snapshot?.status ?? 'loading';
      const configError = status === 'error' ? snapshot?.error ?? '' : undefined;
      if (this.state.configError !== configError || this.state.configStatus !== status) {
        this.state = {
          ...this.state, available: false, writable: snapshot?.writable ?? false, configStatus: status, configError,
        };
        if (notify) this.notify();
      }
      return;
    }
    const rows = Array.isArray(value.rows) ? (value.rows as unknown[]).map(readRow) : [];
    const takeover = resolveTakeoverSettings(value.takeoverMode, value.forceRoute);
    const pstackRoles = normalizePstackRoles(value.pstackRoles);
    const committed = {
      enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_ENABLED,
      takeoverMode: takeover.takeoverMode,
      forceRoute: takeover.forceRoute,
      logEnabled: typeof value.logEnabled === 'boolean' ? value.logEnabled : true,
      logDetails: value.logDetails !== false,
      endpointUrl: typeof value.endpointUrl === 'string' ? value.endpointUrl : '',
      judgeModel: typeof value.judgeModel === 'string' ? value.judgeModel : '',
      fixedRoute: readFixedRoute(value.fixedRoute),
      rows,
    };
    const keyOriginChanged = judgeOrigin(committed.endpointUrl) !== judgeOrigin(this.state.committed.endpointUrl);
    const endpointChanged = committed.endpointUrl !== this.state.committed.endpointUrl
      || committed.judgeModel !== this.state.committed.judgeModel;
    const staged = (key: keyof PageState['committed']): boolean => {
      const equal = key === 'rows' || key === 'fixedRoute'
        ? (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)
        : Object.is;
      const current = this.state[key];
      const pending = this.pendingOps.find((op) => op.path[0] === key);
      return !equal(current, this.state.committed[key]) ||
        (pending?.op === 'set' && !equal(current, pending.value));
    };
    const nextEndpoint = staged('endpointUrl') ? this.state.endpointUrl : committed.endpointUrl;
    const syncedKey = this.keyAfterEndpointChange(nextEndpoint);
    this.state = {
      ...this.state,
      available: snapshot?.status === 'ready',
      configStatus: snapshot?.status ?? 'loading',
      configError: undefined,
      writable: snapshot?.writable ?? false,
      committed,
      connectionRevision: this.state.connectionRevision + Number(endpointChanged),
      enabled: staged('enabled') ? this.state.enabled : committed.enabled,
      takeoverMode: staged('takeoverMode') ? this.state.takeoverMode : committed.takeoverMode,
      forceRoute: staged('forceRoute') ? this.state.forceRoute : committed.forceRoute,
      logEnabled: staged('logEnabled') ? this.state.logEnabled : committed.logEnabled,
      logDetails: staged('logDetails') ? this.state.logDetails : committed.logDetails,
      endpointUrl: staged('endpointUrl') ? this.state.endpointUrl : committed.endpointUrl,
      judgeModel: staged('judgeModel') ? this.state.judgeModel : committed.judgeModel,
      fixedRoute: staged('fixedRoute') ? this.state.fixedRoute : committed.fixedRoute,
      rows: staged('rows') ? this.state.rows : committed.rows,
      key: keyOriginChanged ? { ...syncedKey, configured: false } : syncedKey,
      pstackRoles,
      ...(this.state.pstackDirty ? {} : { pstackDraft: pstackRoles, pstackSaved: false }),
    };
    if (notify) this.notify();
    if (keyOriginChanged) void this.refreshKeyStatus();
  }

  private stage(patch: Partial<PageState>): void {
    this.state = { ...this.state, ...patch };
    this.notify();
  }

  private keyAfterEndpointChange(nextEndpoint: string): KeyState {
    if (judgeOrigin(nextEndpoint) === judgeOrigin(this.state.endpointUrl)) return this.state.key;
    const cleared = this.state.key.text !== '';
    if (!cleared && !this.state.key.originChanged) return this.state.key;
    return {
      ...this.state.key,
      text: '', failed: false, error: '',
      originChanged: this.state.key.originChanged || cleared,
    };
  }

  field(key: 'endpointUrl' | 'judgeModel', value: string): void {
    if (key === 'judgeModel') {
      this.stage({ judgeModel: value });
      return;
    }
    const keyState = this.keyAfterEndpointChange(value);
    this.stage({ endpointUrl: value, key: keyState });
  }

  toggle(key: 'enabled' | 'forceRoute' | 'logEnabled' | 'logDetails', value: boolean): void {
    this.stage({ [key]: value });
    void this.commit(key === 'enabled' ? 'judge' : key);
  }

  setDefaultChoice(choice: SessionChoice): void {
    this.stage(choice === 'off' ? { enabled: false } : { enabled: true, takeoverMode: choice });
    void this.commit('defaultChoice');
  }

  updatePstackDraft(draft: PstackRoleTable): void {
    if (!this.state.available || !this.state.writable || this.state.pstackSaving) return;
    this.stage({ pstackDraft: draft, pstackDirty: true, pstackSaved: false, pstackSaveError: '' });
  }

  async savePstack(roles: PstackRoleTable): Promise<boolean> {
    const form = this.form;
    if (form === null || !this.state.available || !this.state.writable || this.state.pstackSaving) return false;
    if (!this.pstackRolesValid(roles)) {
      this.stage({ pstackSaveError: 'invalid', pstackSaved: false });
      return false;
    }
    const generation = this.generation;
    this.stage({ pstackSaving: true, pstackSaveError: '', pstackSaved: false });
    let ok = false;
    try {
      ok = await form.mutate([{ op: 'set', path: ['pstackRoles'], value: roles }]);
    } catch {
      ok = false;
    }
    if (generation !== this.generation) return false;
    this.stage({
      pstackSaving: false,
      pstackSaveError: ok ? '' : 'rejected',
      ...(ok ? { pstackRoles: roles, pstackDraft: roles, pstackDirty: false, pstackSaved: true } : {}),
    });
    return ok;
  }

  private pstackRolesValid(roles: PstackRoleTable): boolean {
    for (const role of PSTACK_ROLES) {
      const seats = roles[role.id];
      if (!Array.isArray(seats) || seats.length === 0) return false;
      for (const seat of seats) {
        if (seat.inherit) continue;
        if (seat.provider === '' || seat.model === '') return false;
        if (this.state.catalogStatus !== 'ready') {
          if (!pstackSeatSaved(seat, this.state.pstackRoles)) return false;
          continue;
        }
        const option = this.state.models.find(item => item.provider === seat.provider && item.model === seat.model);
        if (option === undefined) return false;
        if (seat.effort !== '' && !option.efforts.includes(seat.effort)) return false;
      }
    }
    return true;
  }

  key(text: string): void {
    this.keyInputOrigin = judgeOrigin(this.state.endpointUrl);
    this.stage({ key: { ...this.state.key, text, failed: false, error: '', originChanged: false } });
  }

  describeRow(index: number, description: string): void {
    const rows = this.state.rows.map((row, at) => at === index ? { ...row, description } : row);
    this.stage({ rows });
  }

  chooseModel(index: number, provider: string, model: string): void {
    const option = this.state.models.find(candidate => candidate.provider === provider && candidate.model === model);
    if (option === undefined) return;
    const rows = this.state.rows.map((row, at) => at === index ? {
      ...row, provider, model,
      effort: option.efforts.includes(row.effort) ? row.effort : '',
    } : row);
    this.stage({ rows });
  }

  chooseEffort(index: number, effort: string | undefined): void {
    const rows = this.state.rows.map((row, at) => at === index
      ? readRow({ ...row, effort: effort ?? '', useDefaultEffort: effort === undefined })
      : row);
    this.stage({ rows });
  }

  chooseFixedModel(provider: string, model: string): void {
    const option = this.state.models.find(candidate => candidate.provider === provider && candidate.model === model);
    if (option === undefined) return;
    const current = this.state.fixedRoute;
    this.stage({
      fixedRoute: readFixedRoute({
        ...current,
        provider,
        model,
        effort: option.efforts.includes(current.effort) ? current.effort : '',
      }),
    });
  }

  chooseFixedEffort(effort: string | undefined): void {
    this.stage({
      fixedRoute: readFixedRoute({
        ...this.state.fixedRoute,
        effort: effort ?? '',
        useDefaultEffort: effort === undefined,
      }),
    });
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
    const nextKey = this.keyAfterEndpointChange(draft.endpointUrl);
    this.stage({
      endpointUrl: draft.endpointUrl,
      judgeModel: draft.judgeModel,
      key: nextKey,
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

  duplicateRow(index: number): void {
    const source = this.state.rows[index];
    if (source === undefined) return;
    const { stableId: _stableId, ...copy } = source;
    const rows = [...this.state.rows];
    rows.splice(index + 1, 0, { ...copy });
    this.stage({ rows });
    void this.commit('rows');
  }

  setAllRowsEnabled(enabled: boolean): void {
    if (this.state.rows.length === 0 || this.state.rows.every((row) => row.enabled === enabled)) return;
    this.stage({ rows: this.state.rows.map((row) => ({ ...row, enabled })) });
    void this.commit('rows');
  }

  commit(section: Section): Promise<void> {
    return this.runWrite(section);
  }

  flush(): Promise<void> {
    return Promise.all([this.commit('judge'), this.commit('fixedRoute'), this.commit('rows')]).then(() => undefined);
  }

  private sectionOps(section: Section): SettingsPathOpLike[] {
    const fields: readonly (keyof PageState['committed'])[] = section === 'judge'
      ? ['endpointUrl', 'judgeModel', 'enabled']
      : section === 'defaultChoice' ? ['enabled', 'takeoverMode'] : [section];
    const ops: SettingsPathOpLike[] = [];
    for (const field of fields) {
      if (field === 'rows') {
        if (!this.fieldDirty(field, this.state.rows)) continue;
        const rows = this.state.rows.map((row) => readRow({ ...row, stableId: row.stableId || crypto.randomUUID() }));
        this.state = { ...this.state, rows };
        ops.push({ op: 'set', path: ['rows'], value: rows });
        continue;
      }
      const value = field === 'fixedRoute' ? readFixedRoute(this.state.fixedRoute) : this.state[field];
      if (this.fieldDirty(field, value)) ops.push({ op: 'set', path: [field], value });
    }
    return ops;
  }

  private fieldDirty(field: keyof PageState['committed'], value: unknown): boolean {
    const same = (left: unknown, right: unknown): boolean => field === 'rows' || field === 'fixedRoute'
      ? JSON.stringify(left) === JSON.stringify(right) : Object.is(left, right);
    const latest = this.pendingOps.filter((op) => op.path[0] === field).at(-1);
    if (latest !== undefined && latest.op === 'set') return !same(value, latest.value);
    return !same(value, this.state.committed[field]);
  }

  private async runWrite(section: Section): Promise<void> {
    const generation = this.generation;
    const form = this.form;
    if (form === null || !this.state.writable) return;

    const ops = this.sectionOps(section);

    let rawKey = section === 'judge' && !this.state.key.writing ? this.state.key.text : '';
    if (rawKey.trim() !== '' && this.keyInputOrigin !== undefined
      && judgeOrigin(this.state.endpointUrl) !== this.keyInputOrigin) {
      rawKey = '';
      this.state = {
        ...this.state,
        key: { ...this.state.key, text: '', failed: false, error: '', originChanged: true },
      };
      this.notify();
    }
    const typedKey = rawKey.trim();
    const keyEndpoint = this.state.endpointUrl;
    if (ops.length === 0 && typedKey === '') {
      if (this.state.writeErrors[section] !== undefined) {
        const errors = { ...this.state.writeErrors };
        delete errors[section];
        this.state = { ...this.state, writeErrors: errors };
        this.notify();
      }
      return;
    }

    const writeId = ++this.nextWriteId;
    this.activeWrites.set(writeId, { section, ops });
    this.state = { ...this.state, writing: section };
    this.notify();

    let failure = '';
    let keyFailed = false;
    if (typedKey !== '') {
      const result = await this.writeKey(keyEndpoint, rawKey, generation);
      if (generation !== this.generation) return;
      if (!result.ok) {
        failure = result.error;
        keyFailed = true;
      }
    }
    if (failure === '' && ops.length > 0) {
      try {
        const landed = await form.mutate(ops);
        if (generation !== this.generation) return;
        if (!landed) failure = this.translate('write.refused');
      } catch (error) {
        if (generation !== this.generation) return;
        failure = error instanceof Error && error.message !== '' ? error.message : this.translate('write.invalid');
      }
    }
    if (generation !== this.generation) return;
    if (failure === '') this.deriveCommitted(false);
    this.activeWrites.delete(writeId);
    const writeErrors = { ...this.state.writeErrors };
    if (failure === '') delete writeErrors[section];
    else if (!keyFailed) writeErrors[section] = failure;
    const writing = [...this.activeWrites.values()].at(-1)?.section ?? '';
    this.state = { ...this.state, writing, writeErrors };
    this.notify();
  }

  private async writeKey(endpoint: string, rawKey: string, generation: number): Promise<{ ok: boolean; error: string }> {
    if (generation !== this.generation) return { ok: false, error: '' };
    const credentials = this.credentials;
    this.state = { ...this.state, key: { ...this.state.key, writing: true } };
    this.notify();
    try {
      if (credentials === null) throw new Error(this.translate('key.unavailable'));
      const ref = await judgeKeyRef(endpoint);
      if (generation !== this.generation) return { ok: false, error: '' };
      if (ref === undefined) throw new Error(this.translate('key.endpointRequired'));
      const response = await credentials.set(ref, rawKey.trim());
      if (generation !== this.generation) return { ok: false, error: '' };
      if (!response.ok) {
        const error = response.error.message || this.translate('key.writeFailed');
        this.state = { ...this.state, key: { ...this.state.key, writing: false, failed: true, error } };
        return { ok: false, error };
      }
      const sameKey = this.state.key.text === rawKey && judgeOrigin(this.state.endpointUrl) === judgeOrigin(endpoint);
      this.state = {
        ...this.state,
        connectionRevision: this.state.connectionRevision + 1,
        key: {
          ...this.state.key, writing: false, failed: false, error: '',
          originChanged: sameKey ? false : this.state.key.originChanged,
          text: sameKey ? '' : this.state.key.text,
        },
      };
      if (sameKey) this.keyInputOrigin = undefined;
      await this.refreshKeyStatus();
      if (generation !== this.generation) return { ok: false, error: '' };
      return { ok: true, error: '' };
    } catch (error) {
      if (generation !== this.generation) return { ok: false, error: '' };
      const message = error instanceof Error && error.message !== '' ? error.message : this.translate('key.writeFailed');
      this.state = { ...this.state, key: { ...this.state.key, writing: false, failed: true, error: message } };
      return { ok: false, error: message };
    }
  }

  async refreshLog(options: { silent?: boolean } = {}): Promise<void> {
    const silent = options.silent === true;
    if (this.logRefreshing) return;
    const remote = this.remote;
    if (remote === null) {
      this.state = { ...this.state, logLoaded: true, logFailed: true };
      this.notify();
      return;
    }
    this.logRefreshing = true;
    const revision = ++this.logLoadRevision;
    if (!silent) {
      this.state = { ...this.state, logLoading: true };
      this.notify();
    }
    try {
      const { entries, recovered } = await remote.log();
      if (revision !== this.logLoadRevision) return;
      this.state = {
        ...this.state, log: entries, logRecovered: recovered, logLoaded: true, logFailed: false,
        ...(silent ? {} : { logLoading: false }),
      };
    } catch {
      if (revision !== this.logLoadRevision) return;
      this.state = {
        ...this.state, logLoaded: true, logFailed: true,
        ...(silent ? {} : { logLoading: false }),
      };
    } finally {
      if (revision === this.logLoadRevision) this.logRefreshing = false;
    }
    this.notify();
  }

  async probe(): ReturnType<DispatchRemoteLike['probe']> {
    if (this.remote === null) return { ok: false, latencyMs: 0, reason: 'unreachable' };
    try {
      return await this.remote.probe();
    } catch {
      return { ok: false, latencyMs: 0, reason: 'unreachable' };
    }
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
