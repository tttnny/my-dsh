import type { AssistantBlockLike } from './row-plan.ts';

function hasReplyContent(blocks: readonly AssistantBlockLike[]): boolean {
  return blocks.some((block) => {
    if (block.kind === 'reasoning' || block.kind === 'tool-call') return false;
    if (block.kind === 'text') return (block.text ?? '').trim() !== '';
    return true;
  });
}

function hasToolCall(blocks: readonly AssistantBlockLike[]): boolean {
  return blocks.some((block) => block.kind === 'tool-call');
}

export interface ConclusionInput {
  status: 'running' | 'settled' | 'interrupted';
  step: number;
  blocks: readonly AssistantBlockLike[];
  answerStep?: number | null | undefined;
  turnSteps?: readonly number[] | undefined;
}

export function isConclusionRow(input: ConclusionInput): boolean {
  const { status, step, blocks, answerStep, turnSteps } = input;

  if (answerStep !== null && answerStep !== undefined) return answerStep === step;

  if (answerStep === undefined) return false;

  const lastStep = turnSteps?.[turnSteps.length - 1];
  if (lastStep !== undefined && lastStep !== step) return false;

  if (status === 'running') return !hasToolCall(blocks);

  return hasReplyContent(blocks) && !hasToolCall(blocks);
}
