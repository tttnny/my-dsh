
import type { TypeRow } from './types.ts';

const QUESTION_KEY = 'task_type';

export const NONE_OPTION_ID = 'none';
export const NONE_CRITERION = 'None of the configured task types applies. Keep the original model selection.';

export const QUESTION_INSTRUCTIONS =
  'Which single task type below does the delegated job best match? '
  + 'Weigh what the job actually requires, not how it is phrased. '
  + 'Choose the number of a matching configured type, including an applicable catch-all type. '
  + 'Choose "none" only if no configured type applies.';

export const PROBE_OPTION_ID = '1';

const PROBE_TASK_TEXT = '连接测试：这是一次判断服务的连通性检查。';

const PROBE_INSTRUCTIONS =
  'Answer with the number of the one option listed below.';

const PROBE_CRITERION = '确认这次调用可以完成。';

export interface JudgeChoice {
  type: 'choice';
  instructions: string;
  criteria: Record<string, string>;
}

export interface JudgeRequest {
  model: string;
  state: { message: string };
  questions: { [QUESTION_KEY]: JudgeChoice };
}

type RowRoute = Pick<TypeRow, 'provider' | 'model' | 'effort' | 'useDefaultEffort'>;

export function isSelectableRow(row: RowRoute): boolean {
  return row.provider.trim() !== '' && row.model.trim() !== '' &&
    (row.useDefaultEffort === true || row.effort.trim() !== '');
}

export function isRowEnabled(row: { enabled?: boolean }): boolean {
  return row.enabled !== false;
}

type RowOffering = RowRoute & { enabled?: boolean; description: string };

export function isOfferedRow(row: RowOffering): boolean {
  return isRowEnabled(row) && row.description.trim() !== '' && isSelectableRow(row);
}

export function selectableRows(rows: readonly TypeRow[]): TypeRow[] {
  return rows.filter(isOfferedRow);
}

export function numberTypeRows<T extends RowOffering>(
  rows: readonly T[],
): (T & { id: number })[] {
  let next = 0;
  return rows.map((row) => {
    if (!isOfferedRow(row)) return { ...row, id: 0 };
    next += 1;
    return { ...row, id: next };
  });
}

export const SUBJECT_HEAD_CHARS = 1400;

export const SUBJECT_TAIL_CHARS = 400;

const LABEL_PREFIX = 'Delegation label: ';

export function composeJudgeSubject(label: string, taskText: string): string {
  const task = clipTaskText(taskText.trim());
  const heading = label.trim();
  if (heading === '') return task;
  return task === '' ? LABEL_PREFIX + heading : `${LABEL_PREFIX}${heading}\n\n${task}`;
}

function clipTaskText(text: string): string {
  if (text.length <= SUBJECT_HEAD_CHARS + SUBJECT_TAIL_CHARS) return text;
  const dropped = text.length - SUBJECT_HEAD_CHARS - SUBJECT_TAIL_CHARS;
  const head = text.slice(0, SUBJECT_HEAD_CHARS);
  const tail = text.slice(text.length - SUBJECT_TAIL_CHARS);
  return `${head}\n… (${dropped} characters omitted) …\n${tail}`;
}

export function buildJudgeRequest(
  rows: readonly TypeRow[],
  model: string,
  subject: string,
): JudgeRequest {
  const criteria: Record<string, string> = {};
  for (const row of selectableRows(rows)) criteria[String(row.id)] = row.description;
  criteria[NONE_OPTION_ID] = NONE_CRITERION;
  return {
    model,
    state: { message: subject },
    questions: {
      [QUESTION_KEY]: {
        type: 'choice',
        instructions: QUESTION_INSTRUCTIONS,
        criteria,
      },
    },
  };
}

export function buildProbeRequest(model: string): JudgeRequest {
  return {
    model,
    state: { message: PROBE_TASK_TEXT },
    questions: {
      [QUESTION_KEY]: {
        type: 'choice',
        instructions: PROBE_INSTRUCTIONS,
        criteria: { [PROBE_OPTION_ID]: PROBE_CRITERION },
      },
    },
  };
}

export function formatJudgeRequest(body: JudgeRequest): string {
  return JSON.stringify(body, null, 2);
}

export function buildPreview(rows: readonly TypeRow[], model: string): string {
  return formatJudgeRequest(
    buildJudgeRequest(rows, model, composeJudgeSubject('（派工时才填：派工标签）', '（派工时才填：任务正文）')),
  );
}

export type JudgeDecision =
  | { kind: 'row'; row: TypeRow }
  | { kind: 'none' }
  | { kind: 'empty' }
  | { kind: 'unmatched' };

export function readChoice(payload: unknown): string | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const body = payload as Record<string, unknown>;
  const answers = body.answers;
  const fromAnswers =
    typeof answers === 'object' && answers !== null
      ? (answers as Record<string, unknown>)[QUESTION_KEY]
      : undefined;
  const candidate = fromAnswers ?? body[QUESTION_KEY];
  if (typeof candidate === 'object' && candidate !== null) {
    const choice = (candidate as Record<string, unknown>).choice;
    if (typeof choice === 'string' && choice.trim() !== '') return choice.trim();
    if (typeof choice === 'number' && Number.isFinite(choice)) return String(choice);
    return undefined;
  }
  if (typeof candidate === 'string' && candidate.trim() !== '') return candidate.trim();
  if (typeof candidate === 'number' && Number.isFinite(candidate)) return String(candidate);
  return undefined;
}

export function readJudgeAnswer(payload: unknown, rows: readonly TypeRow[]): JudgeDecision {
  const choice = readChoice(payload);
  if (choice === undefined) return { kind: 'empty' };
  if (choice === NONE_OPTION_ID) return { kind: 'none' };
  const wanted = Number(choice);
  if (!Number.isFinite(wanted)) return { kind: 'unmatched' };
  const row = rows.find((candidate) => candidate.id === wanted && isOfferedRow(candidate));
  return row === undefined ? { kind: 'unmatched' } : { kind: 'row', row };
}
