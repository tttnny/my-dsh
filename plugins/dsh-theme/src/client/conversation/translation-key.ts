import type { SettingsFormModel, SettingsSecretSpec } from '@deepseek-ai/dsh-client-ui-primitives/client';
import { openAIEndpoint, openAIKeyRef } from '../../openai-endpoint.ts';

type Result<T> = { ok: true; value: T } | { ok: false };
interface CredentialRemote {
  describe(refs: string[]): Promise<Result<Record<string, { configured: boolean; writable: boolean }>>>;
  set(ref: string, value: string): Promise<Result<void>>;
  unset(ref: string): Promise<Result<void>>;
}

export class TranslationKey {
  private target?: string;

  private readonly remote: CredentialRemote;
  private readonly base: () => string;

  constructor(remote: CredentialRemote, base: () => string) {
    this.remote = remote;
    this.base = base;
  }

  specs(): SettingsSecretSpec[] {
    return [
      { field: 'openAIKey', write: value => this.write(value) },
      { field: 'removeOpenAIKey', write: () => this.write() },
    ];
  }

  actions(form: Pick<SettingsFormModel<unknown>, 'actions' | 'field'>) {
    const actions = form.actions();
    const prepare = (field: string) => {
      if (field === 'openAIKey' || field === 'removeOpenAIKey') {
        this.target = openAIEndpoint(form.field('openAIBaseUrl').text);
      } else if (field === 'openAIBaseUrl' || field === 'provider') {
        this.target = undefined;
        actions.edit('openAIKey', '');
        actions.edit('removeOpenAIKey', '');
      }
    };
    return {
      ...actions, describeKey: this.describe,
      edit: (field: string, value: string) => { prepare(field); actions.edit(field, value); },
      resetField: (field: string) => { prepare(field); actions.resetField(field); },
    };
  }

  describe = async (base: string) => {
    const endpoint = openAIEndpoint(base);
    if (!endpoint) return undefined;
    const ref = openAIKeyRef(endpoint);
    const result = await this.remote.describe([ref]);
    return result.ok ? result.value[ref] : undefined;
  };

  private async write(value?: string): Promise<boolean> {
    const base = this.base();
    const endpoint = openAIEndpoint(base);
    if (!endpoint || endpoint !== this.target) return false;
    const ref = openAIKeyRef(endpoint);
    const result = value === undefined ? await this.remote.unset(ref) : await this.remote.set(ref, value);
    return result.ok && (await this.describe(base))?.configured === (value !== undefined);
  }
}
