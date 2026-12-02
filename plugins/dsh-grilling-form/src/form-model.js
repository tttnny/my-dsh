
import { normalizeOption, readExplanation } from './recommendation.js';


/**
 * @typedef {object} QuestionOption
 * @property {string} label 选项身份，也是给用户看的文字：界面照它渲染与存勾选，导入文本照它写回。
 * @property {boolean} recommended 是否推荐；界面据此另画徽标并默认勾上。
 * @property {string} [description] 这个选项的补充说明（去掉首尾空白）；没写时没有这个键。
 *   只负责显示：它不参与选项身份，也不进作答块。
 */

/**
 * @typedef {'single'|'multi'|'free'} QuestionType
 */

/**
 * @typedef {object} Question
 * @property {string} id 题目身份，就是题号的字符串形式；作答表按它取用。
 * @property {number} number 题号：页面画在题干同一行（`1.`），作答块里只写它。
 * @property {string} question 题干。
 * @property {string} [detail] 题目的补充说明（去掉首尾空白）；没写时没有这个键。只负责显示。
 * @property {QuestionType} type 题型。
 * @property {QuestionOption[]} options 选项；自由题没有。
 */

/**
 * @typedef {object} Answer
 * @property {string[]} selected 选中的选项身份（label）。
 * @property {string} custom 自填文字。
 */

/**
 * @typedef {Record<string, Answer>} AnswerTable
 */

/**
 * @typedef {object} AnswerEntry
 * @property {Question} question 命中这一条的题。
 * @property {string[]} selected 命中的选项身份。
 * @property {string} custom 自填文字。
 */

/**
 * @typedef {{ kind: 'parsed', answers: AnswerTable }} ParseHit
 * @typedef {{ kind: 'none'|'malformed', answers: undefined }} ParseMiss
 */

/**
 * @typedef {{ shown: boolean, message: string|undefined }} FormResult
 */

/**
 * @typedef {'running'|'form'|'notShown'|'error'|'unknown'} FormState
 */

/**
 * @typedef {object} FormCall
 * @property {string} callId 那次调用的 id；作答块的身份记号由它推出来（见 importBlockStart）。
 * @property {string[]} questions 它问了什么，按题序；拦下后来那张表时抄给模型看。
 * @property {number} seq 那次调用事件在会话里的位置。
 */

/**
 * @typedef {{ call: FormCall|null, pending: FormCall|null, seen: string[] }} FormGate
 */

/**
 * @typedef {object} StorageLike
 * @property {(key: string) => (string | null)} getItem 读一项。
 * @property {(key: string, value: string) => void} setItem 写一项。
 */

/**
 * @typedef {object} ChatSnapshotLike
 * @property {{ getTurn: (turn: unknown) => unknown }} locations 轮次 → 本轮节点键的索引。
 * @property {{ get: (key: string) => unknown }} nodes 节点键 → 节点。
 * @property {{ nodes?: unknown }} [legacy] 兼容视图：发言节点摊在这里。
 */

/**
 * @typedef {{ type: string, seq: number, data: Record<string, unknown> }} SessionEventLike
 */

export const TOOL_NAME = 'grilling_form';

export const GATE_KEY = 'grillingFormPending';

export const IMPORT_BLOCK_END = '【/拷问作答】';

const formIdEncoder = new TextEncoder();
const FNV64_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;

/** 三种题型的取值：工具 schema 的 enum 与页面分派共用这一份（schema 里写第二份字面量必然在加题型时漂）。
 * @type {readonly QuestionType[]} */
export const QUESTION_TYPES = ['single', 'multi', 'free'];

/**
 * @param {unknown} callId - 那次调用的 id。
 * @returns {string} 4 位记号。
 */
export function shortFormId(callId) {
  const text = typeof callId === 'string' ? callId : '';
  const compact = text.replace(/:ptc:/g, '').replace(/[^0-9a-z]/gi, '').toLowerCase();
  return compact.length >= 4 ? compact.slice(-4) : compact.padStart(4, '0');
}

/**
 * @param {unknown} callId - 那次调用的 id。
 * @returns {string} 起止行。
 */
export function importBlockStart(callId) {
  let hash = FNV64_OFFSET_BASIS;
  for (const byte of formIdEncoder.encode(String(callId))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * FNV64_PRIME);
  }
  return `【拷问作答 #${hash.toString(36).padStart(13, '0')}】`;
}

/**
 * @param {unknown} value - 待判定的值。
 * @returns {value is Record<string, unknown>} 是普通记录时为 true。
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * @param {unknown} text - 待解析的文本。
 * @returns {unknown} 解析结果；解析不出来时 undefined。
 */
function parseJson(text) {
  if (typeof text !== 'string' || text === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * @param {unknown} value - 待判定的值。
 * @returns {boolean} 非字符串或去空白后为空时为 true。
 */
export function isBlank(value) {
  return typeof value !== 'string' || value.trim() === '';
}

/**
 * @param {Record<string, unknown>} question - 模型给的一题。
 * @returns {QuestionType|undefined} 题型。
 */
function readQuestionType(question) {
  return QUESTION_TYPES.find((candidate) => question.type === candidate);
}

/**
 * @param {Record<string, unknown>} question - 模型给的一题。
 * @param {QuestionOption[]} options - 这一题归一化之后的选项。
 * @returns {QuestionType} 页面上画成的题型。
 */
function drawnType(question, options) {
  if (options.length === 0) return 'free';
  return readQuestionType(question) === 'single' ? 'single' : 'multi';
}

/**
 * @param {unknown} options - 模型给的选项。
 * @returns {QuestionOption[]} 归一化之后的选项。
 */
function readOptions(options) {
  if (!Array.isArray(options)) return [];
  return options.filter(isRecord).map((option) => normalizeOption(option));
}

/**
 * @param {unknown} args - 调用的原始参数文本，或已解析的参数对象。
 * @returns {{ questions: Question[], replace: boolean }} 题面与取代标记。
 */
function readRound(args) {
  const parsed = isRecord(args) ? args : parseJson(args);
  if (!isRecord(parsed) || !Array.isArray(parsed.questions) || parsed.questions.length === 0) {
    return { questions: [], replace: false };
  }
  /** @type {Question[]} */
  const questions = [];
  for (const [index, question] of parsed.questions.entries()) {
    if (!isRecord(question)) return { questions: [], replace: false };
    const options = readOptions(question.options);
    const detail = readExplanation(question.detail);
    questions.push({
      id: String(index + 1),
      number: index + 1,
      question: typeof question.question === 'string' ? question.question : '',
      ...detail === undefined ? {} : { detail },
      type: drawnType(question, options),
      options,
    });
  }
  return { questions, replace: parsed.replace === true };
}

/**
 * @param {unknown} args - 调用的原始参数文本，或已解析的参数对象。
 * @returns {Question[]} 题目模型。
 */
export function readQuestions(args) {
  return readRound(args).questions;
}

/**
 * @param {unknown} args - 调用的原始参数文本，或已解析的参数对象。
 * @returns {boolean} 带 replace: true 时为 true。
 */
export function replacesEarlier(args) {
  return readRound(args).replace;
}

/**
 * @param {unknown} questions - 模型给的 questions。
 * @returns {string[]} 逐条违规说明；空数组表示这一轮可以投出去。
 */
export function validateRound(questions) {
  /** @type {string[]} */
  const violations = [];
  if (!Array.isArray(questions)) return violations;
  questions.forEach((question, questionIndex) => {
    if (!isRecord(question)) return;
    const where = `Question ${questionIndex + 1}`;
    if (isBlank(question.question)) {
      violations.push(`${where} has an empty question text; write the question itself in question`);
    }
    const optionList = Array.isArray(question.options) ? question.options : [];
    const seenLabels = new Set();
    optionList.forEach((option, optionIndex) => {
      const normalized = normalizeOption(option);
      if (isBlank(normalized.label)) {
        violations.push(`${where}, option ${optionIndex + 1} has an empty label; every option needs a label the user can read and pick`);
        return;
      }
      if (seenLabels.has(normalized.label)) {
        violations.push(`${where} has two options that render with the same label ${JSON.stringify(normalized.label)}; the form identifies a choice by its label, so make them differ`);
        return;
      }
      seenLabels.add(normalized.label);
    });
  });
  return violations;
}

/**
 * @param {unknown} resultText - 工具结果里的文本。
 * @returns {FormResult|undefined} 形状不认识时 undefined（调用方按调用失败处理）。
 */
function readResult(resultText) {
  const parsed = parseJson(resultText);
  if (!isRecord(parsed) || typeof parsed.ok !== 'boolean') return undefined;
  return { shown: parsed.ok, message: typeof parsed.message === 'string' ? parsed.message : undefined };
}

/**
 * @param {{ argsRaw?: unknown, resultText?: unknown, failed?: boolean }} input - argsRaw：调用的原始参数；
 *   resultText：结果文本（还没落库时为空）；failed：这次调用是否以失败收场。
 * @returns {{
 *   state: FormState,
 *   questions: Question[], message: string|undefined,
 * }} 表单模型；questions 为空表示参数还解析不出来（运行中或不是本插件的形状）。
 */
export function readFormModel({ argsRaw, resultText, failed = false }) {
  const questions = readQuestions(argsRaw);
  const result = readResult(resultText);
  /** @type {FormState} */
  let state;
  if (failed) state = 'error';
  else if (result !== undefined) state = result.shown ? 'form' : 'notShown';
  else if (typeof resultText === 'string' && resultText !== '') state = 'unknown';
  else state = 'running';
  return {
    state,
    questions,
    message: result === undefined ? undefined : result.message,
  };
}

/**
 * @param {{ state: FormState, questions: Question[] }} model - readFormModel / readCallModel 的产物。
 * @returns {boolean} 画表时为 true。
 */
export function drawsForm(model) {
  return model.state === 'form' && model.questions.length > 0;
}

/**
 * @param {{ state: FormState }} model - readFormModel / readCallModel 的产物。
 * @returns {boolean} 画说明时为 true。
 */
export function drawsNote(model) {
  return model.state === 'notShown' || model.state === 'error';
}

/**
 * @param {unknown} content - 结果 content 数组。
 * @returns {string|undefined} 文本。
 */
function firstText(content) {
  if (!Array.isArray(content)) return undefined;
  const text = content.find((block) => isRecord(block) && block.type === 'text');
  return isRecord(text) && typeof text.text === 'string' ? text.text : undefined;
}

/**
 * @param {unknown} block - 工具调用块。
 * @returns {unknown} 原始参数文本；读不到时 undefined。
 */
function argsRawOf(block) {
  if (!isRecord(block)) return undefined;
  const settled = 'kind' in block;
  const call = isRecord(block.call) ? block.call : undefined;
  return (settled ? call?.argsRaw : block.argsRaw) ?? '';
}

/**
 * @param {string|undefined} resultText - 结果文本。
 * @param {Record<string, unknown>|undefined} error - 结果节点上的错误。
 * @returns {string|undefined} 失败说明。
 */
function failureText(resultText, error) {
  if (resultText !== undefined && resultText !== '') return resultText;
  const parts = [error?.name, error?.code].filter((part) => typeof part === 'string' && part !== '');
  return parts.length === 0 ? undefined : parts.join(': ');
}

/**
 * @param {unknown} block - 工具调用块：结果节点，或还在跑/正在准备的那次调用。
 * @returns {{
 *   state: FormState,
 *   questions: Question[], message: string|undefined, failure: string|undefined,
 * }} 表单模型与失败说明。
 */
export function readCallModel(block) {
  if (!isRecord(block)) {
    return { ...readFormModel({ argsRaw: '', resultText: undefined, failed: false }), failure: undefined };
  }
  const settled = 'kind' in block;
  const resultText = settled ? firstText(block.content) : undefined;
  const failed = settled && block.isError === true;
  const error = isRecord(block.error) ? block.error : undefined;
  return {
    ...readFormModel({ argsRaw: argsRawOf(block), resultText, failed }),
    failure: failed ? failureText(resultText, error) : undefined,
  };
}

/**
 * @param {boolean} locked - 这一行锁着没有。
 * @param {unknown} target - 点击落到的那个元素（拿不到时按普通点击算）。
 * @returns {boolean} 该切换勾选时为 true。
 */
export function selectsOnClick(locked, target) {
  if (locked) return false;
  const element = /** @type {{ closest?: (selector: string) => unknown }|null} */ (target);
  if (element === null || typeof element?.closest !== 'function') return true;
  return element.closest('a, button') === null;
}

/**
 * @param {unknown} value - 解析出来的值。
 * @returns {AnswerTable} 干净的作答表。
 */
function sanitizeAnswers(value) {
  if (!isRecord(value)) return {};
  /** @type {AnswerTable} */
  const answers = {};
  for (const [id, answer] of Object.entries(value)) {
    if (!isRecord(answer)) continue;
    const shaped = Array.isArray(answer.selected) || typeof answer.custom === 'string';
    const selected = Array.isArray(answer.selected) ? answer.selected.filter((item) => typeof item === 'string') : [];
    const custom = typeof answer.custom === 'string' ? answer.custom : '';
    if (!shaped && selected.length === 0 && custom === '') continue;
    answers[id] = { selected, custom };
  }
  return answers;
}

/**
 * @param {unknown} answer - 该题的作答。
 * @returns {{selected: string[], custom: string}} 展示用的作答；没作答时两样都空。
 */
export function answerParts(answer) {
  if (!isRecord(answer)) return { selected: [], custom: '' };
  return {
    selected: Array.isArray(answer.selected) ? answer.selected.filter((item) => typeof item === 'string') : [],
    custom: typeof answer.custom === 'string' ? answer.custom.trim() : '',
  };
}

/**
 * @param {unknown} answer - 该题的作答。
 * @returns {{kind: 'option'|'custom', text: string}[]} 逐项；没作答时为空数组。
 */
export function answerItems(answer) {
  const { selected, custom } = answerParts(answer);
  return [
    ...selected.map((label) => /** @type {{kind: 'option'|'custom', text: string}} */ ({ kind: 'option', text: label })),
    ...(custom === '' ? [] : [/** @type {{kind: 'option'|'custom', text: string}} */ ({ kind: 'custom', text: custom })]),
  ];
}

/**
 * @param {Question} question - 题目模型。
 * @param {unknown} answer - 该题的作答。
 * @returns {string[]} 段内各行。
 */
export function importSegmentLines(question, answer) {
  const items = answerItems(answer);
  if (items.length === 0) return [];
  return [
    `${question.number}.`,
    ...items.flatMap((item) => item.text.split('\n').map((line) => `- ${line}`)),
  ];
}

/**
 * @param {Question[]} questions - 题目模型。
 * @param {AnswerTable} answers - 用户自己的作答表（readStoredForm 的产物），或反解出来的那份。
 * @returns {AnswerTable} 表单上真正显示、导入、计数的作答表。
 */
export function applyRecommendedDefaults(questions, answers) {
  /** @type {AnswerTable} */
  const merged = isRecord(answers) ? { ...answers } : {};
  for (const question of questions) {
    if (merged[question.id] === undefined) {
      const selected = question.options.filter((option) => option.recommended).map((option) => option.label);
      if (selected.length > 0) merged[question.id] = { selected, custom: '' };
    }
    if (question.type === 'single' && merged[question.id] !== undefined) {
      merged[question.id] = selectOne(merged[question.id]);
    }
  }
  return merged;
}

/** 单选：一题的作答至多留一项（保留第一项，不是追加）。没选中时自填照旧。
 * @param {Answer} existing - 该题当前的作答。
 * @returns {Answer} 至多一项的作答。 */
function selectOne(existing) {
  const [kept] = existing.selected;
  return { selected: kept === undefined ? [] : [kept], custom: existing.custom };
}

/**
 * @param {Question[]} questions - 题目模型。
 * @param {AnswerTable} answers - 作答表。
 * @returns {string} 正文（不含拷问作答块的起止行）。
 */
export function importBody(questions, answers) {
  /** @type {string[]} */
  const blocks = [];
  for (const question of questions) {
    const lines = importSegmentLines(question, answers[question.id]);
    if (lines.length > 0) blocks.push(lines.join('\n'));
  }
  return blocks.join('\n');
}

/**
 * @param {unknown} draft - 输入框草稿。
 * @param {unknown} callId - 这张表那次调用的 id。
 * @returns {{start: number, end: number, headerLength: number}|undefined} 块的绝对区间；end 是收尾行之后的位置。
 */
function findImportBlock(draft, callId, format = 'compatible') {
  if (typeof draft !== 'string') return undefined;
  const firstHeader = format === 'legacy' ? `【拷问作答 ${shortFormId(callId)}】` : importBlockStart(callId);
  const headers = format === 'compatible'
    ? [firstHeader, `【拷问作答 v2:${encodeURIComponent(String(callId))}】`]
    : [firstHeader];
  for (const header of headers) {
    const start = draft.indexOf(header);
    if (start === -1) continue;
    const stop = draft.indexOf(IMPORT_BLOCK_END, start + header.length);
    if (stop !== -1) return { start, end: stop + IMPORT_BLOCK_END.length, headerLength: header.length };
  }
  return undefined;
}

/**
 * @param {string} body - 块内正文。
 * @param {unknown} callId - 这张表那次调用的 id。
 * @returns {string} 含起止行的块文本。
 */
function blockTextOf(body, callId) {
  const start = importBlockStart(callId);
  return body === '' ? `${start}\n${IMPORT_BLOCK_END}` : `${start}\n${body}\n${IMPORT_BLOCK_END}`;
}

/** 草稿里这张表的块现在长什么样；没有块、或起止行不配对时 undefined（块内正文，不含起止行）。
 * @param {unknown} draft - 当前草稿。
 * @param {unknown} callId - 这张表那次调用的 id。
 * @returns {string|undefined} 块内正文。 */
export function importBlockBody(draft, callId, format = 'compatible') {
  const block = findImportBlock(draft, callId, format);
  if (block === undefined) return undefined;
  const text = /** @type {string} */ (draft).slice(block.start + block.headerLength, block.end - IMPORT_BLOCK_END.length);
  return text.replace(/^\n/, '').replace(/\n$/, '');
}

/**
 * @param {unknown} draft - 当前草稿。
 * @param {string} body - importBody 的产物；空串时导出空块。
 * @param {unknown} callId - 这张表那次调用的 id。
 * @returns {string} 新的草稿文本。
 */
export function applyImport(draft, body, callId) {
  const text = typeof draft === 'string' ? draft : '';
  const block = blockTextOf(body, callId);
  const current = findImportBlock(text, callId);
  if (current !== undefined) return text.slice(0, current.start) + block + text.slice(current.end);
  return text === '' ? block : `${block}\n\n${text}`;
}

/**
 * @param {unknown} draft - 当前草稿。
 * @param {string} body - 当前作答的正文（importBody 的产物）。
 * @param {unknown} callId - 这张表那次调用的 id。
 * @returns {boolean} 草稿里正是这一份时为 true；空作答的块也算一份（块在、里面什么都没有）。
 */
export function draftHasBody(draft, body, callId) {
  return importBlockBody(draft, callId, 'short') === body;
}

const QUESTION_LINE = /^(\d+)\.$/;
const ANSWER_ITEM_LINE = /^[ \t]*- /;

/**
 * @param {Question[]} questions - 题目模型。
 * @param {string} body - 块内文本（起止行已剥掉）。
 * @returns {AnswerEntry[]} 每条是 `{ question, selected, custom }`；一条都认不出时为空数组。
 */
function splitImportedBody(questions, body) {
  const lines = body.split('\n').map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
  /** @type {Map<string, AnswerEntry>} */
  const found = new Map();
  /** @type {AnswerEntry|undefined} */
  let current;
  const flush = () => {
    if (current === undefined) return;
    found.set(current.question.id, current);
  };
  let stray = false;
  for (const line of lines) {
    const header = QUESTION_LINE.exec(line.trim());
    if (header !== null) {
      flush();
      const question = questions[/** @type {number} */ (Number(header[1])) - 1];
      current = question === undefined ? undefined : { question, selected: [], custom: '' };
      continue;
    }
    if (line.trim() === '') continue;
    const marker = ANSWER_ITEM_LINE.exec(line);
    if (marker === null) {
      stray = true;
      continue;
    }
    if (current === undefined) continue;
    const item = line.slice(marker[0].length);
    const option = current.question.options.find((candidate) => candidate.label === item);
    if (option === undefined) current.custom = current.custom === '' ? item : `${current.custom}\n${item}`;
    else current.selected.push(option.label);
  }
  flush();
  if (stray) return [];
  return [...found.values()].map((entry) => ({
    question: entry.question,
    selected: entry.selected,
    custom: entry.custom.replace(/^\n/, '').trim(),
  }));
}

/**
 * @param {Question[]} questions - 题目模型。
 * @param {AnswerEntry[]} entries - splitImportedBody 的产物。
 * @returns {AnswerTable} 作答表。
 */
function asAnswerTable(questions, entries) {
  const answers = blankAnswers(questions);
  for (const entry of entries) {
    answers[entry.question.id] = { selected: entry.selected, custom: entry.custom };
  }
  return answers;
}

/** 一题的**没作答**：显式记一条空作答，推荐默认因此不会被勾回来。
 * @param {Question[]} questions - 题目模型。
 * @returns {AnswerTable} 每题都是空作答的作答表。 */
function blankAnswers(questions) {
  /** @type {AnswerTable} */
  const answers = {};
  for (const question of questions) answers[question.id] = { selected: [], custom: '' };
  return answers;
}

/**
 * @param {unknown} text - 用户发言的文字。
 * @param {Question[]} questions - 题目模型。
 * @param {unknown} callId - 这张表那次调用的 id。
 * @returns {ParseHit|ParseMiss} 反解结果。
 */
export function parseImportedAnswersResult(text, questions, callId, legacy = false) {
  const body = importBlockBody(text, callId) ?? (legacy ? importBlockBody(text, callId, 'legacy') : undefined);
  if (body === undefined) return { kind: 'none', answers: undefined };
  if (isBlank(body)) return { kind: 'parsed', answers: blankAnswers(questions) };
  const entries = splitImportedBody(questions, body);
  return entries.length === 0
    ? { kind: 'malformed', answers: undefined }
    : { kind: 'parsed', answers: asAnswerTable(questions, entries) };
}

/**
 * @param {Question[]} questions - 题目模型。
 * @param {AnswerTable} storedAnswers - 用户自己的作答表（readStoredForm 的产物）。
 * @param {unknown} text - 实发消息的文字。
 * @param {unknown} callId - 这张表那次调用的 id。
 * @returns {{ answers: AnswerTable, fallback: boolean }} 冻结渲染要用的作答表，以及它是不是退回的本地那份。
 */
export function frozenFormAnswers(questions, storedAnswers, text, callId) {
  const parsed = parseImportedAnswersResult(text, questions, callId, true);
  if (parsed.kind === 'parsed') {
    return { answers: applyRecommendedDefaults(questions, parsed.answers), fallback: false };
  }
  return { answers: applyRecommendedDefaults(questions, storedAnswers), fallback: true };
}


/**
 * @returns {FormGate} 初值。
 */
export function initialFormGate() {
  return { call: null, pending: null, seen: [] };
}

/**
 * @param {FormGate} state - 当前状态。
 * @param {SessionEventLike} event - 会话事件。
 * @returns {FormGate} 新状态；不关本插件的事件时是入参本身。
 */
export function foldFormGate(state, event) {
  if (!isRecord(event) || typeof event.type !== 'string') return state;
  const data = isRecord(event.data) ? event.data : {};
  if (event.type === 'tool/call' || event.type === 'tool/ptc-dispatch-start') {
    if (data.name !== TOOL_NAME) return state;
    const questions = readQuestions(data.arguments);
    if (questions.length === 0) return state;
    return {
      ...state,
      call: {
        callId: String((event.type === 'tool/call' ? data.callId : data.subCallId) ?? ''),
        questions: questions.map((question) => question.question),
        seq: typeof event.seq === 'number' ? event.seq : -1,
      },
    };
  }
  if (event.type === 'tool/result') {
    const message = isRecord(data.message) ? data.message : undefined;
    if (message === undefined) return state;
    return settleFormGate(state, String(message.toolCallId), firstText(message.content));
  }
  if (event.type === 'tool/ptc-dispatch') {
    return settleFormGate(state, String(data.subCallId ?? ''), firstText(data.content));
  }
  if (event.type === 'user/message') {
    const pending = state.pending;
    if (pending === null) return state;
    const legacyUnique = state.seen.filter((id) => shortFormId(id) === shortFormId(pending.callId)).length === 1;
    return importBlockBody(messageText(data), pending.callId) === undefined
      && (!legacyUnique || importBlockBody(messageText(data), pending.callId, 'legacy') === undefined)
      ? state
      : { ...state, pending: null };
  }
  return state;
}

/** 完整事件窗口中按当时的待答表归属旧答复；窗口不完整时绝不推断。
 * @param {unknown} window - 会话事件窗口。
 * @param {boolean} open - 会话初始加载已完成。
 * @returns {Map<string, string>} 调用 id 到其最早的旧答复文字。 */
export function legacyRepliesFromWindow(window, open) {
  const replies = new Map();
  if (!open || !isRecord(window) || window.hasMore !== false || !Array.isArray(window.entries)) return replies;
  let gate = initialFormGate();
  for (const entry of window.entries) {
    if (!isRecord(entry) || entry.type !== 'event' || !isRecord(entry.event)) continue;
    const event = /** @type {SessionEventLike} */ (entry.event);
    const pending = gate.pending;
    const next = foldFormGate(gate, event);
    if (event.type === 'user/message' && pending !== null && next.pending === null) {
      const text = messageText(event.data);
      if (importBlockBody(text, pending.callId) === undefined
        && importBlockBody(text, pending.callId, 'legacy') !== undefined && !replies.has(pending.callId)) {
        replies.set(pending.callId, text);
      }
    }
    gate = next;
  }
  return replies;
}

/**
 * @param {FormGate} state - 当前状态。
 * @param {string} callId - 结算的那次调用的 id。
 * @param {string|undefined} resultText - 结果里的文本。
 * @returns {FormGate} 新状态；不是这个候选的结算时是入参本身。
 */
function settleFormGate(state, callId, resultText) {
  const call = state.call;
  if (call === null || callId !== call.callId) return state;
  const result = readResult(resultText);
  return result !== undefined && result.shown
    ? { ...state, call: null, pending: call, seen: [...new Set([...state.seen, call.callId])] }
    : { ...state, call: null };
}

/**
 * @param {unknown} nodes - chat 视图的 legacy.nodes。
 * @param {unknown} callId - 本次工具调用的 callId。
 * @returns {unknown} 那条用户发言节点；这张表还没被作答时为 undefined。
 */
export function formReplyAfter(nodes, callId) {
  if (!Array.isArray(nodes)) return undefined;
  const mineSeq = callSeq(nodes, callId);
  if (mineSeq === undefined) return undefined;
  /** @type {Record<string, unknown>|undefined} */
  let reply;
  for (const node of nodes) {
    if (!isRecord(node)) continue;
    if (node.kind !== 'user' && node.kind !== 'steering') continue;
    if (typeof node.seq !== 'number' || node.seq <= mineSeq) continue;
    if (importBlockBody(messageText(node), callId) === undefined) continue;
    if (reply === undefined || node.seq < /** @type {number} */ (reply.seq)) reply = node;
  }
  return reply;
}

/**
 * @param {unknown[]} nodes - chat 视图的 legacy.nodes。
 * @param {unknown} callId - 这次工具调用的 callId。
 * @returns {number|undefined} 那条调用（或装着它的根块）的 seq。
 */
function callSeq(nodes, callId) {
  for (const node of nodes) {
    if (!isRecord(node) || typeof node.seq !== 'number') continue;
    if (node.callId === callId) return node.seq;
    if (containsCall(node.subCalls, callId)) return node.seq;
  }
  return undefined;
}

/**
 * @param {unknown} subCalls - 一个块的 subCalls。
 * @param {unknown} callId - 要找的调用 id。
 * @returns {boolean} 找得到时为 true。
 */
function containsCall(subCalls, callId) {
  if (!Array.isArray(subCalls)) return false;
  return subCalls.some((child) => isRecord(child)
    && (child.callId === callId || containsCall(child.subCalls, callId)));
}

/**
 * @param {unknown} node - 用户发言节点或消息本体。
 * @returns {string} 发言文字；没有文字时为空串。
 */
export function messageText(node) {
  const content = isRecord(node) && Array.isArray(node.content) ? node.content : [];
  return content
    .filter((block) => isRecord(block) && block.type === 'text' && typeof block.text === 'string')
    .map((block) => /** @type {string} */ (isRecord(block) ? block.text : ''))
    .join('\n');
}

/**
 * @param {unknown} block - 工具调用块。
 * @returns {unknown} 工具名；读不出来时 undefined。
 */
function blockToolName(block) {
  if (!isRecord(block)) return undefined;
  const call = isRecord(block.call) ? block.call : undefined;
  return typeof call?.name === 'string' ? call.name : block.name;
}

/**
 * @param {unknown} chat - chat 视图快照（ChatSnapshotLike）。
 * @param {unknown} turn - 轮次号。
 * @returns {{ block: unknown, toolName: unknown, callId: unknown }|undefined} 本轮的表单调用；没有就不画。
 */
export function roundCall(chat, turn) {
  if (!isRecord(chat)) return undefined;
  const snapshot = /** @type {ChatSnapshotLike} */ (chat);
  const keys = snapshot.locations?.getTurn?.(turn);
  if (!Array.isArray(keys)) return undefined;
  const getNode = snapshot.nodes?.get;
  if (typeof getNode !== 'function') return undefined;
  /** @type {{ block: unknown, toolName: unknown, callId: unknown }|undefined} */
  let last;
  /** @type {{ block: unknown, toolName: unknown, callId: unknown }|undefined} */
  let shown;
  for (const key of keys) {
    if (typeof key !== 'string') continue;
    const node = getNode.call(snapshot.nodes, key);
    if (!isRecord(node) || node.kind !== 'tool-call') continue;
    const data = isRecord(node.data) ? node.data : undefined;
    for (const block of callsIn(data?.root)) {
      if (blockToolName(block) !== TOOL_NAME) continue;
      const call = { block, toolName: TOOL_NAME, callId: block.callId };
      last = call;
      if (drawsForm(readCallModel(block))) shown = call;
    }
  }
  return shown ?? last;
}

/**
 * @param {unknown} block - 一个工具调用块。
 * @returns {Record<string, unknown>[]} 这棵子树里的工具块。
 */
function callsIn(block) {
  if (!isRecord(block)) return [];
  /** @type {Record<string, unknown>[]} */
  const found = blockToolName(block) === undefined ? [] : [block];
  const children = Array.isArray(block.subCalls) ? block.subCalls : [];
  for (const child of children) found.push(...callsIn(child));
  return found;
}

const LATER_TURN_LIMIT = 200;

/**
 * @param {unknown} chat - chat 视图快照（ChatSnapshotLike）。
 * @param {unknown} turn - 这张表所在的轮次号。
 * @returns {boolean} 后面那张把它取代了时为 true。
 */
export function supersededAfter(chat, turn) {
  if (!isRecord(chat) || typeof turn !== 'number') return false;
  const snapshot = /** @type {ChatSnapshotLike} */ (chat);
  for (let later = turn + 1; later <= turn + LATER_TURN_LIMIT; later++) {
    const keys = snapshot.locations?.getTurn?.(later);
    if (!Array.isArray(keys) || keys.length === 0) return false;
    const round = roundCall(chat, later);
    if (round === undefined) continue;
    if (readCallModel(round.block).state !== 'form') continue;
    if (replacesEarlier(argsRawOf(round.block))) return true;
  }
  return false;
}


/**
 * @param {unknown} chat - chat 视图快照（ChatSnapshotLike）。
 * @param {unknown} turn - 这一轮的轮次号。
 * @param {Map<string, string>} [legacyReplies] - 完整事件窗口认出的旧答复。
 * @returns {{ callId: unknown, questions: Question[] }|undefined} 被取代的那张表。
 */
export function replacedForm(chat, turn, legacyReplies = new Map()) {
  if (!isRecord(chat) || typeof turn !== 'number') return undefined;
  const mine = roundCall(chat, turn);
  if (mine === undefined || !replacesEarlier(argsRawOf(mine.block))) return undefined;
  const snapshot = /** @type {ChatSnapshotLike} */ (chat);
  for (let earlier = turn - 1; earlier >= turn - LATER_TURN_LIMIT && earlier >= 0; earlier--) {
    const keys = snapshot.locations?.getTurn?.(earlier);
    if (!Array.isArray(keys) || keys.length === 0) continue;
    const round = roundCall(chat, earlier);
    if (round === undefined) continue;
    const model = readCallModel(round.block);
    if (model.state !== 'form' || model.questions.length === 0) continue;
    if (legacyReplies.has(String(round.callId)) || formReplyAfter(snapshot.legacy?.nodes, round.callId) !== undefined) return undefined;
    return { callId: round.callId, questions: model.questions };
  }
  return undefined;
}

/**
 * @param {Question[]} oldQuestions - 被取代那张表的题面。
 * @param {Question[]} newQuestions - 新表的题面。
 * @param {AnswerTable} oldAnswers - 旧表上用户自己那份作答（readStoredForm 的产物）。
 * @returns {AnswerTable} 落到新表题目 id 上的作答；没有可搬的题时是空表。
 */
export function carryOverAnswers(oldQuestions, newQuestions, oldAnswers) {
  /** @type {AnswerTable} */
  const carried = {};
  for (const question of newQuestions) {
    const source = oldQuestions.find((candidate) => candidate.question === question.question);
    if (source === undefined) continue;
    const answer = isRecord(oldAnswers) ? oldAnswers[source.id] : undefined;
    if (!isRecord(answer)) continue;
    const { selected, custom } = answerParts(answer);
    carried[question.id] = {
      selected: selected.filter((label) => question.options.some((option) => option.label === label)),
      custom,
    };
  }
  return carried;
}

/**
 * @param {unknown} draft - 当前草稿。
 * @param {unknown} fromCallId - 被取代那张表的调用 id。
 * @param {string} body - 新表的作答正文（importBody 的产物）。
 * @param {unknown} callId - 新表那次调用的 id。
 * @returns {string} 新的草稿文本。
 */
export function carryImport(draft, fromCallId, body, callId) {
  const text = typeof draft === 'string' ? draft : '';
  const from = findImportBlock(text, fromCallId);
  if (from === undefined) return applyImport(text, body, callId);
  const without = text.slice(0, from.start) + text.slice(from.end);
  const current = findImportBlock(without, callId);
  const block = blockTextOf(body, callId);
  if (current !== undefined) return without.slice(0, current.start) + block + without.slice(current.end);
  return without.slice(0, from.start) + block + without.slice(from.start);
}



/**
 * @param {unknown} sessionId - 当前会话 id。
 * @returns {string} storage 键。
 */
export function formStorageKey(sessionId) {
  const scope = typeof sessionId === 'string' && sessionId !== '' ? sessionId : 'unknown-session';
  return `dsh-grilling-form.${scope}`;
}

/**
 * @param {unknown} storage - 带 getItem 的存储。
 * @param {string} key - formStorageKey 的产物。
 * @returns {Record<string, unknown>} 记录形状的那份存储；读不出来时为空表。
 */
function readStorage(storage, key) {
  if (!isRecord(storage) || typeof storage.getItem !== 'function') return {};
  try {
    const parsed = parseJson(storage.getItem(key));
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * @param {StorageLike|undefined} storage - 带 getItem/setItem 的存储（可为 undefined）。
 * @param {string} key - formStorageKey 的产物。
 * @param {unknown} callId - 本次调用的 callId。
 * @returns {AnswerTable} 作答表。
 */
export function readStoredForm(storage, key, callId) {
  const all = readStorage(storage, key);
  return sanitizeAnswers(all[storageCallId(callId)]);
}

/**
 * @param {unknown} callId - 本次调用的 callId。
 * @returns {string} storage 里用的键。
 */
function storageCallId(callId) {
  return String(callId);
}

/**
 * @param {StorageLike|undefined} storage - 带 getItem/setItem 的存储（可为 undefined）。
 * @param {string} key - formStorageKey 的产物。
 * @param {unknown} callId - 本次调用的 callId。
 * @param {AnswerTable} answers - 作答表。
 * @returns {void}
 */
export function writeStoredForm(storage, key, callId, answers) {
  if (!isRecord(storage) || typeof storage.setItem !== 'function') return;
  const all = readStorage(storage, key);
  try {
    storage.setItem(key, JSON.stringify({ ...all, [storageCallId(callId)]: sanitizeAnswers(answers) }));
  } catch {
  }
}

/**
 * @param {unknown} value - 待判定的值。
 * @returns {value is FormCall} 是那张表的记录时为 true。
 */
function isFormCall(value) {
  return isRecord(value)
    && typeof value.callId === 'string'
    && Array.isArray(value.questions)
    && value.questions.every((question) => typeof question === 'string')
    && typeof value.seq === 'number';
}

/**
 * @param {unknown} value - 读回来的状态。
 * @returns {FormGate} 闸门状态。
 */
function normalizeGate(value) {
  if (!isRecord(value)) return initialFormGate();
  return {
    call: isFormCall(value.call) ? value.call : null,
    pending: isFormCall(value.pending) ? value.pending : null,
    seen: Array.isArray(value.seen) ? value.seen.filter((id) => typeof id === 'string') : [],
  };
}

/**
 * @param {unknown} state - 投影读出来的状态。
 * @returns {FormCall|null} 待答的表。
 */
export function pendingFormOf(state) {
  return isRecord(state) && isFormCall(state.pending) ? state.pending : null;
}

/**
 * @type {{ key: string, stateVersion: number, stateSchema: { parse: (value: unknown) => FormGate }, init: () => FormGate, apply: (state: FormGate, event: SessionEventLike) => FormGate }}
 */
export const FORM_GATE_UNIT = {
  key: GATE_KEY,
  stateVersion: 4,
  stateSchema: { parse: (value) => normalizeGate(value) },
  init: () => initialFormGate(),
  apply: (state, event) => foldFormGate(state, event),
};
