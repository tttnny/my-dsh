/**
 * The judgement request the plugin sends, and the answer it reads back.
 *
 * Two pure functions live here, so the whole "what did the judge decide"
 * question is answerable without a Host, a socket, or a timer:
 *
 * - {@link buildJudgeRequest} turns the type list plus the task text into the
 *   exact body that goes out.
 * - {@link readJudgeAnswer} turns whatever came back into a decision, treating
 *   every malformed, empty or off-list answer as "no decision" rather than
 *   inventing one.
 *
 * The list rules live here as well, because the criteria map IS the list: which
 * rows are offered ({@link selectableRows}) and what number each carries
 * ({@link numberTypeRows}).
 *
 * The protocol is the System One one: POST a body of `{ model, state,
 * questions }`, where each question is a `choice` carrying an `instructions`
 * line and a `criteria` map of option id to the text that option means. The
 * answer names the chosen option id.
 */

import type { TypeRow } from './types.ts';

/** The one question key the plugin asks. */
const QUESTION_KEY = 'task_type';

/** System One choice key for keeping the original selection. */
export const NONE_OPTION_ID = 'none';
export const NONE_CRITERION = 'None of the configured task types applies. Keep the original model selection.';

export const QUESTION_INSTRUCTIONS =
  'Which single task type below does the delegated job best match? '
  + 'Weigh what the job actually requires, not how it is phrased. '
  + 'Choose the number of a matching configured type, including an applicable catch-all type. '
  + 'Choose "none" only if no configured type applies.';

/** The option id the connectivity check offers: the only one it offers. */
export const PROBE_OPTION_ID = '1';

/** The task text the connectivity check sends. */
const PROBE_TASK_TEXT = '连接测试：这是一次判断服务的连通性检查。';

/**
 * The connectivity check's instructions.
 *
 * It asks for the one option that exists, so an endpoint that understands the
 * protocol at all can answer it: answering it wrong is a failure of the
 * protocol, not of the reader's task list.
 */
const PROBE_INSTRUCTIONS =
  'Answer with the number of the one option listed below.';

/** The single criterion the connectivity check offers. */
const PROBE_CRITERION = '确认这次调用可以完成。';

/** One option of the judge's question. */
export interface JudgeChoice {
  type: 'choice';
  instructions: string;
  criteria: Record<string, string>;
}

/** The exact body sent to the judge endpoint. */
export interface JudgeRequest {
  model: string;
  state: { message: string };
  questions: { [QUESTION_KEY]: JudgeChoice };
}

type RowRoute = Pick<TypeRow, 'provider' | 'model' | 'effort' | 'useDefaultEffort'>;

/** Whether the row has a model route and an explicit effort choice. */
export function isSelectableRow(row: RowRoute): boolean {
  return row.provider.trim() !== '' && row.model.trim() !== '' &&
    (row.useDefaultEffort === true || row.effort.trim() !== '');
}

/**
 * Whether one row is switched on.
 *
 * A row that is switched off stays in the list — the reader keeps it there to
 * turn it back on later — but takes no part in a judgement and carries no
 * number. A missing value counts as switched on, so a row written before the
 * switch existed keeps working.
 *
 * The parameter is narrowed to the one field the rule reads, so a stored row, a
 * numbered row and the page's draft row all satisfy it.
 *
 * @param row - one row, stored or drafted.
 * @returns whether the row takes part in judgements.
 */
export function isRowEnabled(row: { enabled?: boolean }): boolean {
  return row.enabled !== false;
}

type RowOffering = RowRoute & { enabled?: boolean; description: string };

/** Whether the row is on and has both a criterion and a complete route. */
export function isOfferedRow(row: RowOffering): boolean {
  return isRowEnabled(row) && row.description.trim() !== '' && isSelectableRow(row);
}

/**
 * Which rows may be offered to the judge.
 * @param rows - every row on the page, in page order.
 * @returns the rows the judge may choose, in page order.
 */
export function selectableRows(rows: readonly TypeRow[]): TypeRow[] {
  return rows.filter(isOfferedRow);
}

/**
 * Number the rows the judge is offered, in list order.
 *
 * The number is positional and never stored: switching a row off, filling one
 * in, or moving it renumbers the rest. A row that is not offered carries 0 — it
 * has no number to be answered with — so the criteria map is numbered 1..n with
 * no gaps, and the preview, the request and the answer all read the same list.
 *
 * @param rows - the rows as the page holds them, in page order.
 * @returns the rows with their numbers applied, in the same order.
 */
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

/**
 * How much of a delegated task's opening the judge reads.
 *
 * The judge answers one multiple-choice question; the opening of a task says
 * what kind of job it is, and the rest is usually detail the choice does not
 * turn on. Bounding it keeps the request small and keeps one enormous
 * delegation from crowding out the type list it is being weighed against.
 */
export const SUBJECT_HEAD_CHARS = 1400;

/**
 * How much of a task's closing the judge reads.
 *
 * Supplementary requirements are written at the end — "also run the review" —
 * so the tail is kept rather than the middle.
 */
export const SUBJECT_TAIL_CHARS = 400;

/** Opening words of the label line the judge reads above the task. */
const LABEL_PREFIX = 'Delegation label: ';

/**
 * Build the subject the judge is asked to classify.
 *
 * Two parts, in the order the reader would put them: the delegation's own label
 * — a summary the delegating agent wrote, which carries its intent — and then
 * the task text itself. The label alone is a display phrase of a few words, too
 * little to classify by; the task text alone loses that intent when it opens
 * with boilerplate.
 *
 * @param label - the delegation label, or '' when the child has none.
 * @param taskText - the delegated task text, or '' when it cannot be read.
 * @returns the subject to send, bounded to {@link SUBJECT_HEAD_CHARS} plus
 *   {@link SUBJECT_TAIL_CHARS} characters of task text.
 */
export function composeJudgeSubject(label: string, taskText: string): string {
  const task = clipTaskText(taskText.trim());
  const heading = label.trim();
  if (heading === '') return task;
  return task === '' ? LABEL_PREFIX + heading : `${LABEL_PREFIX}${heading}\n\n${task}`;
}

/**
 * Bound a task text to its opening and closing.
 *
 * The dropped middle is named rather than silently removed, so a reader looking
 * at the logged request can tell truncation from a short task. The marker is
 * English like the rest of the protocol, so it reads as a note from the plugin
 * rather than as part of the task, whatever language the task is written in.
 *
 * @param text - the task text.
 * @returns the text, or its head and tail around a count of what was dropped.
 */
function clipTaskText(text: string): string {
  if (text.length <= SUBJECT_HEAD_CHARS + SUBJECT_TAIL_CHARS) return text;
  const dropped = text.length - SUBJECT_HEAD_CHARS - SUBJECT_TAIL_CHARS;
  const head = text.slice(0, SUBJECT_HEAD_CHARS);
  const tail = text.slice(text.length - SUBJECT_TAIL_CHARS);
  return `${head}\n… (${dropped} characters omitted) …\n${tail}`;
}

/**
 * Build the exact body sent to the judge endpoint.
 *
 * @param rows - the numbered rows, in page order.
 * @param model - the judge model id.
 * @param subject - the text the judge classifies, from {@link composeJudgeSubject}.
 * @returns the request body.
 */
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

/**
 * Build the body the connectivity check sends.
 *
 * It carries its own single option rather than the reader's task types: the
 * question the button answers is "does this endpoint and model work", and that
 * question has an answer before any type list exists. Requiring a finished list
 * first would make the check unable to tell a reader with an empty list from a
 * reader whose endpoint is down.
 *
 * @param model - the judge model id.
 * @returns the request body.
 */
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

/**
 * Serialize one request body the way the page shows it.
 *
 * The preview displays this text. The call sends the same object as compact JSON.
 *
 * @param body - the request body.
 * @returns the pretty-printed JSON.
 */
export function formatJudgeRequest(body: JudgeRequest): string {
  return JSON.stringify(body, null, 2);
}

/**
 * The text the configuration page's preview shows.
 *
 * It is the request body minus the subject, because no delegation exists until
 * one happens; the preview marks both spots the subject will fill rather than
 * inventing a task. The two markers are told apart, because the real subject is
 * a label line followed by the task text and the preview should read that way.
 *
 * @param rows - the numbered rows, in page order.
 * @param model - the judge model id.
 * @returns the pretty-printed preview text.
 */
export function buildPreview(rows: readonly TypeRow[], model: string): string {
  return formatJudgeRequest(
    buildJudgeRequest(rows, model, composeJudgeSubject('（派工时才填：派工标签）', '（派工时才填：任务正文）')),
  );
}

/** What reading the judge's answer produced. */
export type JudgeDecision =
  | { kind: 'row'; row: TypeRow }
  | { kind: 'none' }
  | { kind: 'empty' }
  | { kind: 'unmatched' };

/**
 * Find the chosen option id inside whatever the endpoint answered.
 *
 * The protocol's own shape is `answers.<key>.choice`; the two fallbacks are the
 * ones the reference clients read, so an endpoint that answers the shorter way
 * still works. Choices can be nonempty strings or finite numbers. Other values
 * yield `undefined`.
 *
 * @param payload - the decoded response body.
 * @returns the chosen option id, or undefined when the body names none.
 */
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

/**
 * Turn the judge's answer into a decision.
 *
 * The special choice asks to keep the original selection. Type choices match
 * their numeric value, so an endpoint that answers `"3"` and one that answers
 * `3` agree. An unknown choice is `unmatched`; an absent one is `empty`.
 *
 * @param payload - the decoded response body.
 * @param rows - the selectable rows, in page order.
 * @returns the decision.
 */
export function readJudgeAnswer(payload: unknown, rows: readonly TypeRow[]): JudgeDecision {
  const choice = readChoice(payload);
  if (choice === undefined) return { kind: 'empty' };
  if (choice === NONE_OPTION_ID) return { kind: 'none' };
  const wanted = Number(choice);
  if (!Number.isFinite(wanted)) return { kind: 'unmatched' };
  const row = rows.find((candidate) => candidate.id === wanted && isOfferedRow(candidate));
  return row === undefined ? { kind: 'unmatched' } : { kind: 'row', row };
}
