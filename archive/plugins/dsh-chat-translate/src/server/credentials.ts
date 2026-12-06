
export const TRANSLATE_API_KEY_REF = 'TRANSLATE_API_KEY';

export interface KeyReader {
  getApiKey(): string;
}

export interface CredentialsServiceLike {
  resolve(ref: string): Promise<{ value: string; source?: string } | undefined>;
}

export class CredentialsReader implements KeyReader {
  private service: CredentialsServiceLike;
  private cachedKey = '';
  private refreshing: Promise<void> | null = null;

  constructor(service: CredentialsServiceLike) {
    this.service = service;
  }

  async init(): Promise<void> {
    await this.refresh();
  }

  async refresh(): Promise<void> {
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      try {
        const resolved = await this.service.resolve(TRANSLATE_API_KEY_REF);
        this.cachedKey = (resolved?.value ?? '').trim();
      } catch (err) {
        console.warn('[dsh-chat-translate] Failed to resolve TRANSLATE_API_KEY:', err);
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  getApiKey(): string {
    return this.cachedKey;
  }
}
