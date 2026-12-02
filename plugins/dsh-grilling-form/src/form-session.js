
import {
  applyImport,
  applyRecommendedDefaults,
  carryImport,
  carryOverAnswers,
  draftHasBody,
  formStorageKey,
  frozenFormAnswers,
  importBlockBody,
  importBody,
  readStoredForm,
  writeStoredForm,
} from './form-model.js';

/** 作答表要的是「记录」形状；给别的形状就当成空表，交给写操作去建。
 * @param {unknown} value - 待判定的值。
 * @returns {import('./form-model.js').AnswerTable} 记录形状的那份；不是记录时为空表。 */
function asAnswerTable(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? /** @type {import('./form-model.js').AnswerTable} */ (value)
    : {};
}

/** 单选的一题：至多留一项——勾上一个就换掉上一个（取最新勾的那个），取消到空就是空。
 * @param {import('./form-model.js').Answer} existing - 该题当前的作答。
 * @param {{selected: string[]}} answers - 这次改动带来的作答。
 * @returns {import('./form-model.js').Answer} 至多一项的作答。 */
function overwriteOne(existing, answers) {
  const { selected } = answers;
  const kept = selected.length <= 1 ? selected : [selected[selected.length - 1]];
  return { selected: kept, custom: existing.custom };
}

/**
 * @param {{
 *   sessionId: unknown, callId: unknown,
 *   storage: import('./form-model.js').StorageLike|undefined,
 *   carried: import('./form-model.js').AnswerTable|undefined,
 * }} input - 会话、轮次、存储，以及从被取代那张表搬过来的作答。
 * @returns {import('./form-model.js').AnswerTable} 用户自己那份作答表（可能为空）。
 */
export function initialFormAnswers({ sessionId, callId, storage, carried }) {
  const own = readStoredForm(storage, formStorageKey(sessionId), callId);
  return carried === undefined ? own : { ...carried, ...own };
}

/**
 * @param {{
 *   sessionId: unknown, storage: import('./form-model.js').StorageLike|undefined,
 *   replaced: { callId: unknown, questions: import('./form-model.js').Question[] }|undefined,
 *   questions: import('./form-model.js').Question[],
 * }} input - 会话与存储、被取代的那张表、新表的题面。
 * @returns {import('./form-model.js').AnswerTable|undefined} 搬过来的作答；没有取代者时 undefined。
 */
export function carriedAnswers({ sessionId, storage, replaced, questions }) {
  if (replaced === undefined) return undefined;
  const old = readStoredForm(storage, formStorageKey(sessionId), replaced.callId);
  return carryOverAnswers(replaced.questions, questions, old);
}

/**
 * @param {{
 *   questions: import('./form-model.js').Question[],
 *   sessionId: unknown, callId: unknown, replacedCallId: unknown,
 *   replyText: string|undefined, superseded: boolean,
 *   storedAnswers: import('./form-model.js').AnswerTable,
 *   storage: import('./form-model.js').StorageLike|undefined,
 *   draft: unknown,
 * }} input - questions：题面；sessionId / callId：存储与配对；replacedCallId：被这张表取代的那张的
 *   id（用户点导入时把草稿里旧表那块换成这张表的）；replyText：实发消息里那张作答块（给了就是冻结态）；
 *   superseded：后面那张把它取代了；storedAnswers：用户自己那份；storage：带 getItem/setItem 的存储；
 *   draft：当前草稿（用来算「导入了没」「草稿里那份是不是已经旧了」）。
 * @returns {{
 *   readOnly: boolean, superseded: boolean, fallback: boolean,
 *   answers: import('./form-model.js').AnswerTable,
 *   draftState: 'empty'|'none'|'current'|'stale', draftBody: string,
 *   toggle: (id: string, label: string) => import('./form-model.js').AnswerTable,
 *   setCustom: (id: string, custom: string) => import('./form-model.js').AnswerTable,
 *   importInto: (draft: unknown) => string,
 * }} 表单作答过程。
 */
export function createFormSession({ questions, sessionId, callId, replacedCallId, replyText, superseded, storedAnswers, storage, draft }) {
  const readOnly = replyText !== undefined || superseded === true;
  const stored = asAnswerTable(storedAnswers);
  const frozen = replyText === undefined ? undefined : frozenFormAnswers(questions, stored, replyText, callId);
  const answers = frozen === undefined ? applyRecommendedDefaults(questions, stored) : frozen.answers;
  const body = importBody(questions, answers);
  const storageKey = formStorageKey(sessionId);

  /** 写穿：冻结之后一律不写（改不了了），返回的是**用户自己那份**的新表。
   * @param {string} id - 题目 id。
   * @param {import('./form-model.js').Answer} next - 这一题的新作答。
   * @returns {import('./form-model.js').AnswerTable} 用户自己那份的新表。 */
  const commit = (id, next) => {
    if (readOnly) return stored;
    const merged = { ...stored, [id]: next };
    writeStoredForm(storage, storageKey, callId, merged);
    return merged;
  };
  /** 这一题此刻显示的那份作答；没有就是空的一份。
   * @param {string} id - 题目 id。
   * @returns {import('./form-model.js').Answer} 该题显示中的作答。 */
  const shownAnswer = (id) => answers[id] ?? { selected: [], custom: '' };
  /**
   * @param {string} id - 题目 id。
   * @param {Partial<import('./form-model.js').Answer> & {selected?: string[]}} change - 这一题要改的字段。
   * @returns {import('./form-model.js').AnswerTable} 用户自己那份的新表。
   */
  const editAnswer = (id, change) => {
    const question = questions.find((candidate) => candidate.id === id);
    const current = shownAnswer(id);
    const next = question?.type === 'single' && change.selected !== undefined
      ? overwriteOne(current, { selected: change.selected })
      : { ...current, ...change };
    return commit(id, next);
  };
  /** 勾选 / 取消一个选项：界面按 label 记，同一个 label 就是同一项。
   * @param {string} id - 题目 id。
   * @param {string} label - 选项身份。
   * @returns {import('./form-model.js').AnswerTable} 用户自己那份的新表。 */
  const toggle = (id, label) => {
    const { selected } = shownAnswer(id);
    return editAnswer(id, {
      selected: selected.includes(label)
        ? selected.filter((item) => item !== label)
        : [...selected, label],
    });
  };
  /** 每题的自填空：选项覆盖不到的情况写在这里。
   * @param {string} id - 题目 id。
   * @param {string} custom - 自填文字。
   * @returns {import('./form-model.js').AnswerTable} 用户自己那份的新表。 */
  const setCustom = (id, custom) => commit(id, { ...shownAnswer(id), custom });
  /** 导入：草稿里这张表的块换成当前作答（没有就放在最前面），草稿里别的字一个不动；
   * 这一轮取代了前面那张表时，旧表那块一并拿掉换成这张表的。一项作答都没有也照导——
   * 空块本身就是「我明确什么都没选」这一次作答。
   * @param {unknown} draftText - 当前草稿。
   * @returns {string} 新的草稿文本；冻结（含被取代）时原样返回入参（它不是字符串时按空串算）。 */
  const importInto = (draftText) => (
    readOnly
      ? (typeof draftText === 'string' ? draftText : '')
      : replacedCallId === undefined
        ? applyImport(draftText, body, callId)
        : carryImport(draftText, replacedCallId, body, callId)
  );

  return {
    readOnly,
    superseded: superseded === true,
    fallback: frozen === undefined ? false : frozen.fallback,
    answers,
    draftState: draftStateOf({ readOnly, body, draft, callId }),
    draftBody: body,
    toggle,
    setCustom,
    importInto,
  };
}

/**
 * @param {{readOnly: boolean, body: string, draft: unknown, callId: unknown}} input - 会话算出来的几件事。
 * @returns {'empty'|'none'|'current'|'stale'} 状态。
 */
function draftStateOf({ readOnly, body, draft, callId }) {
  if (readOnly) return 'empty';
  if (draftHasBody(draft, body, callId)) return 'current';
  return importBlockBody(draft, callId) === undefined ? 'none' : 'stale';
}
