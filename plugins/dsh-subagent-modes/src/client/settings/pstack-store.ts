import type { PstackRoleTable } from '../../pstack/roles.ts';
import { defaultPstackRoles, normalizePstackRoles, PSTACK_ROLES } from '../../pstack/roles.ts';
import type { ModelProviderGroup } from '@deepseek-ai/dsh-api-settings-controller/types';
import {
  buildModelOptions, type ConfigFormLike, type ModelOption, type ModelsRemoteLike,
} from './store.ts';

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

function initialState(): PstackPageState {
  return {
    available: false,
    configStatus: 'loading',
    writable: false,
    roles: defaultPstackRoles(),
    draft: defaultPstackRoles(),
    dirty: false,
    saved: false,
    models: [],
    catalogStatus: 'loading',
    saving: false,
    saveError: '',
  };
}

export class PstackCardStore {
  private state: PstackPageState = initialState();
  private listeners = new Set<() => void>();
  private form: ConfigFormLike | null = null;
  private models: ModelsRemoteLike | null = null;
  private offForm: (() => void) | null = null;
  private generation = 0;
  private modelRevision = 0;

  attach(options: { form: ConfigFormLike | null; models: ModelsRemoteLike | null }): void {
    this.offForm?.();
    this.offForm = null;
    this.generation++;
    this.form = options.form;
    this.models = options.models;
    this.state = initialState();
    if (this.form !== null) {
      this.offForm = this.form.subscribe(() => this.derive());
      this.derive();
    }
    void this.loadModels();
  }

  detach(): void {
    this.generation++;
    this.offForm?.();
    this.offForm = null;
    this.form = null;
    this.models = null;
    this.modelRevision++;
    this.listeners.clear();
    this.state = initialState();
  }

  getState(): PstackPageState { return this.state; }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private notify(): void { for (const listener of [...this.listeners]) listener(); }

  private derive(): void {
    const snapshot = this.form?.getSnapshot();
    const value = snapshot?.value;
    const status = snapshot?.status ?? 'loading';
    if (value === undefined) {
      this.state = {
        ...this.state,
        available: false,
        configStatus: status,
        writable: false,
        configError: status === 'unavailable' || status === 'error' ? 'unavailable' : undefined,
      };
      this.notify();
      return;
    }
    const roles = normalizePstackRoles(value.pstackRoles);
    const available = status === 'ready';
    this.state = {
      ...this.state,
      available,
      configStatus: status,
      writable: available && (snapshot?.writable ?? false),
      configError: undefined,
      roles,
      ...(this.state.dirty ? {} : { draft: roles, saved: false }),
    };
    this.notify();
  }

  updateDraft(draft: PstackRoleTable): void {
    if (!this.state.available || !this.state.writable || this.state.saving) return;
    this.state = { ...this.state, draft, dirty: true, saved: false, saveError: '' };
    this.notify();
  }

  async loadModels(): Promise<void> {
    const revision = ++this.modelRevision;
    this.state = { ...this.state, catalogStatus: 'loading', models: [] };
    this.notify();
    let groups: readonly ModelProviderGroup[] | undefined;
    try {
      const response = await this.models?.catalog();
      if (response?.ok) groups = response.value.groups;
    } catch { }
    if (revision !== this.modelRevision) return;
    this.state = groups === undefined
      ? { ...this.state, catalogStatus: 'unavailable', models: [] }
      : { ...this.state, catalogStatus: 'ready', models: buildModelOptions(groups) };
    this.notify();
  }

  async save(roles: PstackRoleTable): Promise<boolean> {
    const form = this.form;
    if (form === null || !this.state.available || !this.state.writable || this.state.saving) return false;
    if (!this.rolesValid(roles)) {
      this.state = { ...this.state, saveError: 'invalid', saved: false };
      this.notify();
      return false;
    }
    const generation = this.generation;
    this.state = { ...this.state, saving: true, saveError: '', saved: false };
    this.notify();
    let ok = false;
    try {
      ok = await form.mutate([{ op: 'set', path: ['pstackRoles'], value: roles }]);
    } catch {
      ok = false;
    }
    if (generation !== this.generation) return false;
    this.state = {
      ...this.state,
      saving: false,
      saveError: ok ? '' : 'rejected',
      ...(ok ? { roles, draft: roles, dirty: false, saved: true } : {}),
    };
    this.notify();
    return ok;
  }

  private rolesValid(roles: PstackRoleTable): boolean {
    for (const role of PSTACK_ROLES) {
      const seats = roles[role.id];
      if (!Array.isArray(seats) || seats.length === 0) return false;
      for (const seat of seats) {
        if (seat.inherit) continue;
        if (seat.provider === '' || seat.model === '' || this.state.catalogStatus !== 'ready') return false;
        const option = this.state.models.find(item => item.provider === seat.provider && item.model === seat.model);
        if (option === undefined) return false;
        if (seat.effort !== '' && !option.efforts.includes(seat.effort)) return false;
      }
    }
    return true;
  }
}

export const pstackCardStore = new PstackCardStore();
