
export type FoldedReplies = 'all' | 'final';

export interface ChatPresentationPolicy {
  readonly settledReasoningPreview: boolean;
  readonly foldedReplies: FoldedReplies;
}

const NO_PREVIEW_MODE = 'compact';

export const DEFAULT_MODE = 'standard';

export const DEFAULT_FOLDED_REPLIES: FoldedReplies = 'all';

const SNAPSHOTS: Readonly<Record<`${'preview' | 'plain'}:${FoldedReplies}`, ChatPresentationPolicy>> = {
  'preview:all': Object.freeze({ settledReasoningPreview: true, foldedReplies: 'all' }),
  'preview:final': Object.freeze({ settledReasoningPreview: true, foldedReplies: 'final' }),
  'plain:all': Object.freeze({ settledReasoningPreview: false, foldedReplies: 'all' }),
  'plain:final': Object.freeze({ settledReasoningPreview: false, foldedReplies: 'final' }),
};

export function policyFor(mode: string, foldedReplies: string): ChatPresentationPolicy {
  const preview = mode !== NO_PREVIEW_MODE ? 'preview' : 'plain';
  const folded: FoldedReplies = foldedReplies === 'final' ? 'final' : 'all';
  return SNAPSHOTS[`${preview}:${folded}`];
}

export function policyForMode(mode: string): ChatPresentationPolicy {
  return policyFor(mode, DEFAULT_FOLDED_REPLIES);
}

interface ModeFormLike {
  getSnapshot(): { status: string; value?: Record<string, unknown> };
  subscribe(listener: () => void): () => void;
}

export class ChatPresentation {
  private policy: ChatPresentationPolicy = policyForMode(DEFAULT_MODE);
  private listeners = new Set<() => void>();
  private form: ModeFormLike | null = null;
  private unsubscribe: (() => void) | null = null;

  attach(form: ModeFormLike | null | undefined): void {
    this.detach();
    if (!form) {
      this.policy = policyForMode(DEFAULT_MODE);
      return;
    }
    this.form = form;
    this.read();
    this.unsubscribe = form.subscribe(() => this.read());
  }

  detach(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.form = null;
  }

  getSnapshot = (): ChatPresentationPolicy => this.policy;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private read(): void {
    const form = this.form;
    if (!form) return;
    let value: Record<string, unknown> | undefined;
    try {
      const snap = form.getSnapshot();
      value = snap.status === 'ready' ? snap.value : undefined;
    } catch {
      value = undefined;
    }
    const raw = typeof value?.transcriptView === 'string' ? value.transcriptView : '';
    const rawFolded = typeof value?.foldedReplies === 'string' ? value.foldedReplies : '';
    const next = policyFor(raw, rawFolded);
    if (next !== this.policy) {
      this.policy = next;
      for (const listener of [...this.listeners]) {
        try {
          listener();
        } catch {
        }
      }
    }
  }
}

export function createChatPresentation(): ChatPresentation {
  return new ChatPresentation();
}

export const chatPresentation = createChatPresentation();
