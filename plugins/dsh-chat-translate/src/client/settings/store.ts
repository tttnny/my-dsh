import { describeError } from '../../describe-error.ts';
import { DEFAULT_PROMPT, isDefaultPrompt, resolvePrompt } from '../../prompt.ts';


export interface CommittedConfig {
  enabled: boolean;
  aiTimeoutMs: number;
  baseUrl: string;
  model: string;
  prompt: string;
  aiConfigured: boolean;
}

export interface DraftField {
  text: string;
  dirty: boolean;
  invalid: boolean;
}

const CONFIG_DRAFT_FIELDS = ['baseUrl', 'model', 'aiTimeoutMs', 'prompt'] as const;
type ConfigDraftField = (typeof CONFIG_DRAFT_FIELDS)[number];

export interface SettingsPageState {
  available: boolean;
  writable: boolean;
  committed: CommittedConfig;
  baseUrl: DraftField;
  model: DraftField;
  aiTimeoutMs: DraftField;
  prompt: DraftField;
  apiKey: { text: string; dirty: boolean };
  dirty: boolean;
  invalid: boolean;
  saving: boolean;
  saveFailed: boolean;
}

interface SaveDraft {
  fields: Partial<Record<ConfigDraftField, string>>;
  apiKey?: SettingsPageState['apiKey'];
  invalid: boolean;
}

export const SETTINGS_NAMESPACE = 'dsh-chat-translate';
export const TRANSLATE_API_KEY_REF = 'TRANSLATE_API_KEY';

export const AI_TIMEOUT_MIN = 500;
export const AI_TIMEOUT_MAX = 900000;

export type SettingsPathOpLike =
  | { op: 'set'; path: string[]; value: unknown }
  | { op: 'unset'; path: string[] };

export interface ConfigFormLike {
  getSnapshot(): {
    status: 'loading' | 'ready' | 'unavailable';
    value?: Record<string, unknown>;
    writable: boolean;
    revision?: number;
  };
  subscribe(listener: () => void): () => void;
  mutate(ops: readonly SettingsPathOpLike[], expectedRevision?: number): Promise<unknown>;
}

export type RemoteResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code?: string; message: string; details?: unknown } };

export interface CredentialsRemoteLike {
  describe(
    refs: string[]
  ): Promise<RemoteResult<Record<string, { configured: boolean; source?: string; writable: boolean }>>>;
  set(ref: string, value: string): Promise<RemoteResult<void>>;
  unset(ref: string): Promise<RemoteResult<void>>;
}

const DEFAULT_CONFIG: CommittedConfig = {
  enabled: true,
  aiTimeoutMs: 600000,
  baseUrl: '',
  model: '',
  prompt: '',
  aiConfigured: false,
};

export function parseTimeout(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return undefined;
  const rounded = Math.round(parsed);
  return rounded < AI_TIMEOUT_MIN || rounded > AI_TIMEOUT_MAX ? undefined : rounded;
}

class SettingsStore {
  private state: SettingsPageState = {
    available: false,
    writable: false,
    committed: { ...DEFAULT_CONFIG },
    baseUrl: { text: '', dirty: false, invalid: false },
    model: { text: '', dirty: false, invalid: false },
    aiTimeoutMs: { text: '', dirty: false, invalid: false },
    prompt: { text: '', dirty: false, invalid: false },
    apiKey: { text: '', dirty: false },
    dirty: false,
    invalid: false,
    saving: false,
    saveFailed: false,
  };
  private listeners = new Set<() => void>();
  private form: ConfigFormLike | null = null;
  private credentials: CredentialsRemoteLike | null = null;
  private unsubscribeForm: (() => void) | null = null;
  private keyConfigured = false;
  private seeded: CommittedConfig | null = null;
  private inflight: Promise<void> | null = null;
  private writeTail = Promise.resolve();
  private pendingSave: SaveDraft | null = null;
  private activeSave: SaveDraft | null = null;

  attach(form: ConfigFormLike | null, credentials: CredentialsRemoteLike | null): void {
    if (this.unsubscribeForm) {
      this.unsubscribeForm();
      this.unsubscribeForm = null;
    }
    this.form = form;
    this.credentials = credentials;
    this.seeded = null;
    this.pendingSave = null;
    if (form) {
      this.unsubscribeForm = form.subscribe(() => this.deriveCommitted());
      this.deriveCommitted();
    }
    void this.refreshKeyStatus();
  }

  getState(): SettingsPageState {
    return this.state;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private deriveCommitted(): void {
    const form = this.form;
    if (!form) return;
    const snap = form.getSnapshot();
    const value = snap.value;
    if (!value || typeof value !== 'object') return;
    const committed: CommittedConfig = { ...DEFAULT_CONFIG };
    if (typeof value.enabled === 'boolean') committed.enabled = value.enabled;
    const timeout = value.aiTimeoutMs;
    if (typeof timeout === 'number' && Number.isFinite(timeout)) {
      committed.aiTimeoutMs = Math.min(Math.max(Math.round(timeout), AI_TIMEOUT_MIN), AI_TIMEOUT_MAX);
    }
    if (typeof value.baseUrl === 'string') committed.baseUrl = value.baseUrl;
    if (typeof value.model === 'string') committed.model = value.model;
    if (typeof value.prompt === 'string') committed.prompt = value.prompt;
    committed.aiConfigured = Boolean(committed.baseUrl && committed.model && this.keyConfigured);
    this.state = {
      ...this.state,
      available: snap.status === 'ready',
      writable: snap.writable,
      committed,
    };
    this.seedDrafts();
  }

  private seedDrafts(): void {
    const committed = this.state.committed;
    const prev = this.seeded;
    const changed = (field: ConfigDraftField): boolean =>
      prev === null || (prev[field] !== committed[field]
        && this.activeSave?.fields[field] === undefined && this.pendingSave?.fields[field] === undefined);
    const stages = this.state;
    this.state = {
      ...stages,
      baseUrl: changed('baseUrl')
        ? { text: committed.baseUrl, dirty: false, invalid: false }
        : stages.baseUrl,
      model: changed('model')
        ? { text: committed.model, dirty: false, invalid: false }
        : stages.model,
      aiTimeoutMs: changed('aiTimeoutMs')
        ? { text: String(committed.aiTimeoutMs), dirty: false, invalid: false }
        : stages.aiTimeoutMs,
      prompt: changed('prompt')
        ? { text: resolvePrompt(committed.prompt), dirty: false, invalid: false }
        : stages.prompt,
    };
    this.seeded = committed;
    this.deriveDrafts();
  }

  private deriveDrafts(): void {
    const committed = this.state.committed;
    const stages = this.state;
    const timeout = parseTimeout(stages.aiTimeoutMs.text);
    this.state = {
      ...stages,
      baseUrl: {
        text: stages.baseUrl.text,
        dirty: stages.baseUrl.text.trim() !== committed.baseUrl.trim(),
        invalid: false,
      },
      model: {
        text: stages.model.text,
        dirty: stages.model.text.trim() !== committed.model.trim(),
        invalid: false,
      },
      aiTimeoutMs: {
        text: stages.aiTimeoutMs.text,
        dirty:
          (timeout === null ? String(DEFAULT_CONFIG.aiTimeoutMs) : timeout === undefined ? stages.aiTimeoutMs.text : String(timeout)) !==
          String(committed.aiTimeoutMs),
        invalid: timeout === undefined,
      },
      prompt: {
        text: stages.prompt.text,
        dirty: resolvePrompt(stages.prompt.text) !== resolvePrompt(committed.prompt),
        invalid: false,
      },
    };
    this.recomputeGate();
  }

  private recomputeGate(): void {
    const s = this.state;
    const fields = [s.baseUrl, s.model, s.aiTimeoutMs, s.prompt];
    this.state = {
      ...s,
      dirty: fields.some((field) => field.dirty) || s.apiKey.dirty,
      invalid: fields.some((field) => field.invalid),
    };
    this.notify();
  }

  draft(field: 'baseUrl' | 'model' | 'aiTimeoutMs' | 'prompt' | 'apiKey', text: string): void {
    this.state = {
      ...this.state,
      [field]: field === 'apiKey' ? { text, dirty: true } : { ...this.state[field], text },
      saveFailed: false,
    };
    this.deriveDrafts();
  }

  restoreDefaultPrompt(): void {
    this.draft('prompt', DEFAULT_PROMPT);
  }

  async setEnabled(enabled: boolean): Promise<void> {
    this.state = { ...this.state, committed: { ...this.state.committed, enabled } };
    this.notify();
    const form = this.form;
    if (!form || !this.state.writable) return;
    await this.enqueueWrite(async () => {
      if (this.form !== form) return;
      await form.mutate([{ op: 'set', path: ['enabled'], value: enabled }]).catch(() => {});
    });
  }

  settlePromptDraft(): void {
    if (!isDefaultPrompt(this.state.prompt.text)) return;
    this.state = {
      ...this.state,
      prompt: { text: resolvePrompt(this.state.committed.prompt), dirty: false, invalid: false },
    };
    this.recomputeGate();
  }

  save(): Promise<void> {
    const fields: SaveDraft['fields'] = {};
    for (const field of CONFIG_DRAFT_FIELDS) {
      if (this.state[field].dirty || this.activeSave?.fields[field] !== undefined) {
        fields[field] = this.state[field].text;
      }
    }
    this.pendingSave = {
      fields,
      ...(this.state.apiKey.dirty ? { apiKey: this.state.apiKey } : {}),
      invalid: this.state.invalid,
    };
    this.inflight ??= this.enqueueWrite(() => this.flushSaves());
    return this.inflight;
  }

  private enqueueWrite(write: () => Promise<void>): Promise<void> {
    const task = this.writeTail.then(write);
    this.writeTail = task.catch(() => {});
    return task;
  }

  private async flushSaves(): Promise<void> {
    try {
      while (this.pendingSave !== null) {
        const draft = this.pendingSave;
        this.pendingSave = null;
        if (!(await this.runSave(draft))) {
          this.pendingSave = null;
          break;
        }
      }
    } finally {
      this.inflight = null;
    }
  }

  private async runSave(draft: SaveDraft): Promise<boolean> {
    if (draft.invalid) return true;
    const form = this.form;
    const credentials = this.credentials;
    const { committed } = this.state;

    const ops: SettingsPathOpLike[] = [];
    const baseUrl = draft.fields.baseUrl?.trim() ?? committed.baseUrl.trim();
    const model = draft.fields.model?.trim() ?? committed.model.trim();
    const timeout = draft.fields.aiTimeoutMs === undefined ? committed.aiTimeoutMs : parseTimeout(draft.fields.aiTimeoutMs);
    if (baseUrl !== committed.baseUrl.trim()) {
      ops.push(baseUrl === '' ? { op: 'unset', path: ['baseUrl'] } : { op: 'set', path: ['baseUrl'], value: baseUrl });
    }
    if (model !== committed.model.trim()) {
      ops.push(model === '' ? { op: 'unset', path: ['model'] } : { op: 'set', path: ['model'], value: model });
    }
    if (timeout === null) {
      if (committed.aiTimeoutMs !== DEFAULT_CONFIG.aiTimeoutMs) {
        ops.push({ op: 'unset', path: ['aiTimeoutMs'] });
      }
    } else if (typeof timeout === 'number' && timeout !== committed.aiTimeoutMs) {
      ops.push({ op: 'set', path: ['aiTimeoutMs'], value: timeout });
    }
    const prompt = draft.fields.prompt?.trim();
    const committedPrompt = committed.prompt.trim();
    if (prompt !== undefined && prompt !== committedPrompt) {
      ops.push(isDefaultPrompt(prompt) ? { op: 'unset', path: ['prompt'] } : { op: 'set', path: ['prompt'], value: prompt });
    }

    if ((!form || !this.state.writable || ops.length === 0) && draft.apiKey === undefined) return true;
    this.activeSave = draft;
    this.state = { ...this.state, saving: true };
    this.notify();

    let landed = true;
    if (ops.length > 0 && form) {
      landed = await form
        .mutate(ops, form.getSnapshot().revision)
        .then((result) => result !== false)
        .catch(() => false);
    }
    if (this.form === form && this.credentials === credentials && landed && draft.apiKey !== undefined) {
      landed = (await this.saveApiKey(draft.apiKey.text)).ok;
    }
    this.activeSave = null;
    if (this.form !== form || this.credentials !== credentials) {
      this.state = { ...this.state, saving: false };
      this.notify();
      return true;
    }

    if (!landed) {
      this.state = { ...this.state, saving: false, saveFailed: true };
      this.notify();
      return false;
    }

    this.state = {
      ...this.state,
      saving: false,
      saveFailed: false,
    };
    if (draft.apiKey !== undefined) {
      if (this.state.apiKey === draft.apiKey) this.state.apiKey = { text: '', dirty: false };
      if (this.pendingSave?.apiKey === draft.apiKey) delete this.pendingSave.apiKey;
    }
    for (const field of CONFIG_DRAFT_FIELDS) {
      if (draft.fields[field] !== this.state[field].text) continue;
      const saved = this.state.committed[field];
      const text = field === 'prompt' ? resolvePrompt(String(saved)) : String(saved);
      this.state[field] = { text, dirty: false, invalid: false };
    }
    this.deriveDrafts();
    return true;
  }

  async refreshKeyStatus(): Promise<void> {
    if (!this.credentials) return;
    try {
      const res = await this.credentials.describe([TRANSLATE_API_KEY_REF]);
      if (!res.ok) return;
      const info = res.value[TRANSLATE_API_KEY_REF];
      this.keyConfigured = Boolean(info?.configured);
      this.deriveCommitted();
    } catch {
    }
  }

  async saveApiKey(apiKey: string): Promise<{ ok: boolean; error?: string }> {
    if (!this.credentials) {
      return { ok: false, error: '凭据服务不可用（非回环页面）' };
    }
    try {
      const key = apiKey.trim();
      const res = key
        ? await this.credentials.set(TRANSLATE_API_KEY_REF, key)
        : await this.credentials.unset(TRANSLATE_API_KEY_REF);
      if (!res.ok) {
        return { ok: false, error: res.error?.message || '保存失败' };
      }
      await this.refreshKeyStatus();
      return { ok: true };
    } catch (err: any) {
      return { ok: false, error: describeError(err) };
    }
  }

  dispose(): void {
    if (this.unsubscribeForm) {
      this.unsubscribeForm();
      this.unsubscribeForm = null;
    }
    this.form = null;
    this.credentials = null;
    this.pendingSave = null;
    this.listeners.clear();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {}
    }
  }
}

export const settingsStore = new SettingsStore();
