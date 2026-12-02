import type { BlockOutcome, BlockFailKind } from './translate-store.ts';
import type { ProseMark } from './styles.ts';

export interface AssistantBlockLike {
  readonly kind: string;
  readonly text?: string;
  readonly attachment?: unknown;
  readonly block?: unknown;
}

export type RowPlanEntry =
  | { type: 'reasoning'; key: number; blockIndex: number; text: string }
  | {
      type: 'prose';
      key: number;
      textIndex: number;
      text: string;
      translated: string | null;
      mark: ProseMark;
      showingOriginal: boolean;
      fail: string | null;
      failKind: BlockFailKind | null;
      retryBusy: boolean;
    }
  | { type: 'images'; key: number; attachments: readonly unknown[] }
  | { type: 'unknown'; key: number; block: unknown }
  | { type: 'stopped'; key: number };

export interface RowPlan {
  entries: RowPlanEntry[] | null;
  texts: string[];
}

export interface RowPlanInput {
  blocks: readonly AssistantBlockLike[];
  streaming: boolean;
  interrupted: boolean;
  groupPart?: string;
  channel: ChannelState;
  outcomes?: readonly (BlockOutcome | null)[];
  frozen?: number;
  retrying?: readonly number[];
  originalKeys?: ReadonlySet<number>;
  conclusion?: boolean;
}

function isBlankText(value: string | undefined): boolean {
  return (value ?? '').trim() === '';
}

export function proseTexts(
  blocks: readonly AssistantBlockLike[],
  groupPart?: string,
  conclusion = false
): string[] {
  const texts: string[] = [];
  if (conclusion || groupPart === 'reasoning') return texts;
  for (const block of blocks) {
    if (block.kind === 'text' && !isBlankText(block.text)) texts.push(block.text ?? '');
  }
  return texts;
}

export function growingTailIndex(
  blocks: readonly AssistantBlockLike[],
  groupPart: string | undefined,
  options: { conclusion?: boolean } = {}
): number {
  return Math.max(0, proseTexts(blocks, groupPart, options.conclusion ?? false).length - 1);
}

export const NOT_CONFIGURED_DETAIL = 'no translation request was sent: the channel is not configured';

export type ChannelState =
  | 'ready'
  | 'unconfigured'
  | 'off';

export function planAssistantRow(input: RowPlanInput): RowPlan {
  const {
    blocks,
    streaming,
    interrupted,
    groupPart,
    channel,
    outcomes,
    frozen,
    retrying,
    originalKeys,
    conclusion = false,
  } = input;

  const hasVisible = streaming || interrupted || blocks.some((block) => block.kind !== 'tool-call');
  if (!hasVisible) return { entries: null, texts: [] };

  const texts = proseTexts(blocks, groupPart, conclusion);

  const textChannel: ChannelState = conclusion ? 'off' : channel;

  const entries: RowPlanEntry[] = [];
  let textIndex = 0;
  let imageRun: unknown[] | null = null;

  const flushImages = (): void => {
    if (imageRun !== null) {
      entries.push({ type: 'images', key: entries.length, attachments: imageRun });
      imageRun = null;
    }
  };

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block === undefined) continue;
    if (groupPart === 'reasoning' && block.kind !== 'reasoning') continue;
    if (groupPart === 'response' && block.kind === 'reasoning') continue;

    switch (block.kind) {
      case 'text': {
        flushImages();
        const blank = isBlankText(block.text);
        const index = textIndex;
        if (!blank && !conclusion) textIndex += 1;
        const key = entries.length;
        const settled = index < (frozen ?? Number.POSITIVE_INFINITY);
        const attemptable = !blank && textChannel === 'ready' && settled;
        const unconfigured = !blank && textChannel === 'unconfigured' && settled;
        const outcome: BlockOutcome | null = attemptable && outcomes !== undefined ? outcomes[index] ?? null : null;
        let mark: ProseMark = null;
        let fail: string | null = null;
        let failKind: BlockFailKind | null = null;
        let retryBusy = false;
        if (unconfigured) {
          mark = 'failed';
          fail = NOT_CONFIGURED_DETAIL;
          failKind = 'not-configured';
        }
        if (outcome !== null && outcome.ok) {
          mark = 'translated';
        } else if (outcome !== null) {
          mark = 'failed';
          fail = outcome.detail ?? null;
          failKind = outcome.reason ?? 'channel';
          retryBusy = retrying?.includes(index) ?? false;
        }
        entries.push({
          type: 'prose',
          key,
          textIndex: index,
          text: block.text ?? '',
          translated: outcome !== null && outcome.ok ? outcome.translated : null,
          mark,
          showingOriginal: outcome !== null && outcome.ok && (originalKeys?.has(key) ?? false),
          fail,
          failKind,
          retryBusy,
        });
        break;
      }
      case 'reasoning':
        flushImages();
        entries.push({ type: 'reasoning', key: entries.length, blockIndex: i, text: block.text ?? '' });
        break;
      case 'image':
        if (imageRun === null) imageRun = [];
        imageRun.push(block.attachment);
        break;
      case 'tool-call':
        flushImages();
        break;
      default:
        flushImages();
        entries.push({ type: 'unknown', key: entries.length, block: block.block ?? null });
    }
  }
  flushImages();

  const showStopped =
    interrupted &&
    (groupPart === undefined ||
      groupPart === 'response' ||
      !blocks.some((block) => block.kind !== 'reasoning' && block.kind !== 'tool-call'));
  if (showStopped) entries.push({ type: 'stopped', key: entries.length });

  return { entries, texts };
}
