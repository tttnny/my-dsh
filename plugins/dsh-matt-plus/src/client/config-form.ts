export interface ConfigFormSnapshot {
  status: 'loading' | 'ready' | 'unavailable';
  value?: Partial<Record<string, unknown>>;
  writable?: boolean;
  revision?: number;
}

export interface ConfigForm {
  getSnapshot(): ConfigFormSnapshot;
  subscribe(listener: () => void): () => void;
  set(field: string, value: unknown): Promise<boolean>;
}
