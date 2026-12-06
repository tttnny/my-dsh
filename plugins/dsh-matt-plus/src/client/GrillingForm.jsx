import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Button,
  IconBranchOutlineRegular,
  IconCheckOutlineRegular,
  IconDownloadOutlineRegular,
  IconInspectOutlineRegular,
  IconQuestionOutlineRegular,
  MarkdownDelegateProvider,
  MarkdownText,
  Tag,
} from '@deepseek-ai/dsh-client-ui-primitives';
import {
  answerItems,
  drawsForm,
  drawsNote,
  readCallModel,
  selectsOnClick,
  TOOL_NAME,
} from '../form-model.js';
import { formAtTurn, legacyRepliesFromWindow } from '../form-history.ts';
import { carriedAnswers, createFormSession, initialFormAnswers } from '../form-session.js';

/**
 * @typedef {(key: string, params?: Record<string, unknown>) => string} Translate
 */

/**
 * @typedef {{ views: { get: (name: string) => unknown } }} ConversationSnapshot
 */

/**
 * @typedef {object} FormSessionProps
 * @property {unknown} sessionId 当前会话 id（storage 按它分份）。
 * @property {Translate} t 本插件的取词函数。
 * @property {(selector: (state: { draft: string }) => unknown) => unknown} useInput 订阅原生输入状态。
 * @property {{ setDraft: (text: string) => void }} inputActions 输入动作；写草稿走这里。
 */

/**
 * @typedef {FormSessionProps & {
 *   turn: { turn: unknown, end?: { seq?: unknown } },
 *   useConversation: (selector: (snapshot: ConversationSnapshot) => unknown) => unknown,
 *   openFile?: (path: string) => void,
 *   forkAt?: (seq: number) => Promise<unknown>,
 *   eventSource?: { subscribe: (fn: () => void) => () => void, getSnapshot: () => unknown },
 *   useSession?: (selector: (state: { openState: string }) => boolean) => boolean,
 * }} TailProps
 */

/**
 * @typedef {FormSessionProps & {
 *   block: unknown,
 *   toolName: string,
 *   inspect?: () => void,
 * }} RowProps
 */

/**
 * @typedef {FormSessionProps & {
 *   model: { state: import('../form-model.js').FormState, questions: import('../form-model.js').Question[], message: string|undefined, failure: string|undefined },
 *   toolName: unknown,
 *   callId: unknown,
 *   replacedCallId: unknown,
 *   carried: import('../form-model.js').AnswerTable|undefined,
 *   replyText: string|undefined,
 *   superseded: boolean,
 *   forkSeq: number|undefined,
 *   openFile?: (path: string) => void,
 *   forkAt?: (seq: number) => Promise<unknown>,
 * }} GrillingFormProps
 */

/**
 * @typedef {{
 *   code: { copyLabel: string, copiedLabel: string },
 *   footnotes: string,
 * }} MarkdownLabelsLike
 */

/**
 * @typedef {{
 *   questions: import('../form-model.js').Question[],
 *   answers: import('../form-model.js').AnswerTable,
 *   locked: boolean,
 *   t: Translate,
 *   markdownLabels: MarkdownLabelsLike,
 *   onToggleOption: (question: import('../form-model.js').Question, label: string) => void,
 *   onCustom: (question: import('../form-model.js').Question, custom: string) => void,
 * }} QuestionListProps
 */

/**
 * @typedef {{
 *   question: import('../form-model.js').Question,
 *   answer: import('../form-model.js').Answer|undefined,
 *   locked: boolean,
 *   t: Translate,
 *   markdownLabels: MarkdownLabelsLike,
 *   onToggleOption: (question: import('../form-model.js').Question, label: string) => void,
 *   onCustom: (question: import('../form-model.js').Question, custom: string) => void,
 * }} OptionListProps
 */

const emptyEventSource = { subscribe: () => () => {}, getSnapshot: () => undefined };

/**
 * @param {TailProps} props - 轮次尾部的槽位数据、标准属性与注入的分叉动作。
 * @returns {import('react').ReactNode} 本轮的表单；本轮没有表就什么都不画。
 */
export function GrillingFormTail({ turn, sessionId, t, useInput, useConversation, inputActions, openFile, forkAt, eventSource, useSession }) {
  const source = eventSource ?? emptyEventSource;
  const eventWindow = useSyncExternalStore(
    (listener) => source.subscribe(listener), () => source.getSnapshot(), () => source.getSnapshot(),
  );
  const open = useSession?.((state) => state.openState === 'open') ?? false;
  const chat = /** @type {import('../form-model.js').ChatSnapshotLike|undefined} */ (
    useConversation((snapshot) => snapshot.views.get('chat'))
  );
  const legacyReplies = legacyRepliesFromWindow(eventWindow, open);
  const form = formAtTurn(chat, turn?.turn, legacyReplies);
  if (form === undefined) return null;
  const { model, callId, replyText, superseded } = form;
  const replaced = replyText === undefined && !superseded ? form.replaced : undefined;
  const carried = carriedAnswers({ sessionId, storage: storageOf(), replaced, questions: model.questions });
  return (
    <GrillingForm
      model={model}
      toolName={TOOL_NAME}
      callId={callId}
      replacedCallId={replaced?.callId}
      carried={carried}
      sessionId={sessionId}
      t={t}
      useInput={useInput}
      inputActions={inputActions}
      replyText={replyText}
      superseded={superseded}
      forkSeq={typeof turn?.end?.seq === 'number' ? turn.end.seq : undefined}
      openFile={openFile}
      forkAt={forkAt}
    />
  );
}

/**
 * @param {RowProps} props - 槽位给的行数据与取词函数。
 * @returns {import('react').ReactNode} 说明；投出去的轮次什么都不画。
 */
export function GrillingFormRow({ block, toolName, t, inspect }) {
  const model = readCallModel(block);
  const unrenderable = model.state === 'unknown' || (model.state === 'form' && !drawsForm(model));
  if (!drawsNote(model) && !unrenderable) return null;
  return (
    <div className="dsg-root" data-tool={toolName} data-state={model.state}>
      <div className="dsg-form">
        {unrenderable ? <p className="dsg-failure">{t('row.unrenderable')}</p> : model.state === 'notShown'
          ? <p className="dsg-verdict">{model.message ?? t('row.notShown')}</p>
          : <p className="dsg-failure">{model.failure ?? t('row.failed')}</p>}
      </div>
      {inspect === undefined ? null : (
        <button type="button" className="dsg-inspectButton" onClick={inspect}>
          <IconInspectOutlineRegular />
          {t('row.inspect')}
        </button>
      )}
    </div>
  );
}

/**
 * @param {Translate} t - 取词函数。
 * @returns {MarkdownLabelsLike} 代码块与脚注的文案。
 */
function useMarkdownLabels(t) {
  return useMemo(() => ({
    code: { copyLabel: t('row.copyCode'), copiedLabel: t('row.copiedCode') },
    footnotes: t('row.footnotes'),
  }), [t]);
}

/**
 * @param {GrillingFormProps} props - 表单模型、作答来源、分叉切点与交互回调。
 * @returns {import('react').ReactNode} 这一轮的表单。
 */
function GrillingForm({ model, toolName, callId, replacedCallId, carried, sessionId, t, useInput, inputActions, replyText, superseded, forkSeq, openFile, forkAt }) {
  const draft = useInput((state) => state.draft);
  const markdownLabels = useMarkdownLabels(t);

  const [storedAnswers, setStoredAnswers] = useState(
    () => initialFormAnswers({ sessionId, callId, storage: storageOf(), carried: undefined }),
  );
  const forkInFlight = useRef(false);
  const [forkStatus, setForkStatus] = useState('idle');
  const session = createFormSession({
    questions: model.questions,
    sessionId,
    callId,
    replacedCallId,
    replyText,
    superseded,
    storedAnswers: carried === undefined ? storedAnswers : { ...carried, ...storedAnswers },
    storage: storageOf(),
    draft,
  });
  const { readOnly, answers, draftState } = session;

  const onFork = typeof forkAt === 'function' && forkSeq !== undefined
    ? async () => {
      if (forkInFlight.current) return;
      forkInFlight.current = true;
      setForkStatus('pending');
      try {
        await forkAt(forkSeq);
        setForkStatus('idle');
      } catch {
        setForkStatus('failed');
      } finally {
        forkInFlight.current = false;
      }
    }
    : undefined;
  const forkLabel = t(forkStatus === 'pending' ? 'row.forkPending' : forkStatus === 'failed' ? 'row.forkFailed' : 'row.fork');

  /** 勾选 / 取消一个选项：写操作交回用户自己那份的新表，显示那份由内壳重算。
   * @type {(question: import('../form-model.js').Question, label: string) => void} */
  const toggleOption = (question, label) => setStoredAnswers(session.toggle(question.id, label));
  /** 每题的自填空：选项覆盖不到的情况写在这里。
   * @type {(question: import('../form-model.js').Question, custom: string) => void} */
  const writeCustom = (question, custom) => setStoredAnswers(session.setCustom(question.id, custom));
  const onImport = () => inputActions.setDraft(session.importInto(draft));

  if (superseded) {
    return (
      <div className="dsg-root" data-tool={toolName} data-state={model.state} data-superseded="true">
        <div className="dsg-form">
          <p className="dsg-superseded">{t('row.superseded')}</p>
        </div>
      </div>
    );
  }

  const footer = (
    <div className="dsg-footer">
      {onFork === undefined ? null : (<>
        <Button
          className="dsg-fork"
          variant="outline"
          size="sm"
          icon={<IconBranchOutlineRegular />}
          onClick={onFork}
          disabled={forkStatus === 'pending'}
          aria-busy={forkStatus === 'pending'}
        >
          {forkLabel}
        </Button>
        <span className="dsg-forkStatus" role="status">{forkStatus === 'idle' ? '' : forkLabel}</span>
      </>)}
      {readOnly ? null : (
        <Button
          className="dsg-import"
          variant="outline"
          size="sm"
          icon={draftState === 'current' ? <IconCheckOutlineRegular /> : <IconDownloadOutlineRegular />}
          onClick={onImport}
        >
          {t(importLabelKey(draftState))}
        </Button>
      )}
    </div>
  );

  return (
    <MarkdownDelegateProvider openFile={openFile}>
      <div
        className="dsg-root"
        data-tool={toolName}
        data-state={model.state}
        {...readOnly ? { 'data-readonly': 'true' } : {}}
      >
        <div className="dsg-form">
          {readOnly ? (
            <p className="dsg-summary">
              <span className="dsg-summaryIcon">
                <IconQuestionOutlineRegular />
              </span>
              {t('row.frozenSummary', {
                total: model.questions.length,
                answered: questionsAnswered(model.questions, answers),
              })}
            </p>
          ) : <p className="dsg-summary">{t('row.progress', {
            total: model.questions.length,
            answered: questionsAnswered(model.questions, answers),
          })}</p>}
          <QuestionList
            questions={model.questions}
            answers={answers}
            locked={readOnly}
            t={t}
            markdownLabels={markdownLabels}
            onToggleOption={toggleOption}
            onCustom={writeCustom}
          />
          {footer}
        </div>
      </div>
    </MarkdownDelegateProvider>
  );
}

/** 导入键的文案键：还没导入与已经旧了都叫他点「更新输入框」，已经是当前那份就只是「已导入」。
 * @param {string} draftState - 内壳算出来的草稿状态。
 * @returns {string} 字典键。 */
function importLabelKey(draftState) {
  if (draftState === 'current') return 'row.imported';
  if (draftState === 'stale') return 'row.updateImport';
  return 'row.import';
}

/** 这一轮答了几题（按显示那份算），冻结摘要用；判据只有 answerItems 一处。
 * @param {import('../form-model.js').Question[]} questions - 题目模型。
 * @param {import('../form-model.js').AnswerTable} answers - 显示中的作答表。
 * @returns {number} 有作答的题数。 */
function questionsAnswered(questions, answers) {
  return questions.filter((question) => answerItems(answers[question.id]).length > 0).length;
}

function storageOf() {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * @param {QuestionListProps} props - 题目、作答与交互回调。
 * @returns {import('react').ReactNode} 列表。
 */
function QuestionList({ questions, answers, locked, t, markdownLabels, onToggleOption, onCustom }) {
  return (
    <div className="dsg-list">
      {questions.map((question) => (
        <div className="dsg-item" key={question.id}>
          <div className="dsg-question">
            <span className="dsg-number">{question.number}.</span>
            <span className="dsg-type">{t(`type.${question.type}`)}</span>
            <div className="dsg-questionText">
              <MarkdownText text={question.question} labels={markdownLabels} variant="compact" />
            </div>
          </div>
          {question.detail === undefined ? null : (
            <div className="dsg-questionDetail">
              <MarkdownText text={question.detail} labels={markdownLabels} variant="compact" />
            </div>
          )}
          <OptionList
            question={question}
            answer={answers[question.id]}
            locked={locked}
            t={t}
            markdownLabels={markdownLabels}
            onToggleOption={onToggleOption}
            onCustom={onCustom}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * @param {OptionListProps} props - 题目、当前作答、锁定状态与回调。
 * @returns {import('react').ReactNode} 该题的作答区。
 */
function OptionList({ question, answer, locked, t, markdownLabels, onToggleOption, onCustom }) {
  const selected = answer?.selected ?? [];
  const free = question.type === 'free';
  return (
    <div className="dsg-options">
      {question.options.map((option) => (
        <OptionRow
          key={option.label}
          question={question}
          option={option}
          checked={selected.includes(option.label)}
          locked={locked}
          t={t}
          markdownLabels={markdownLabels}
          onToggleOption={onToggleOption}
        />
      ))}
      <textarea
        className="dsg-custom"
        rows={free ? 4 : 2}
        readOnly={locked}
        value={answer?.custom ?? ''}
        placeholder={free ? undefined : t('row.customPlaceholder')}
        onChange={locked ? () => {} : (event) => onCustom(question, event.target.value)}
      />
    </div>
  );
}

/**
 * @param {{
 *   question: import('../form-model.js').Question,
 *   option: import('../form-model.js').QuestionOption,
 *   checked: boolean,
 *   locked: boolean,
 *   t: Translate,
 *   markdownLabels: MarkdownLabelsLike,
 *   onToggleOption: (question: import('../form-model.js').Question, label: string) => void,
 * }} props - 所属题目、这个选项、当前是否选中、锁定状态与回调。
 * @returns {import('react').ReactNode} 这一项。
 */
function OptionRow({ question, option, checked, locked, t, markdownLabels, onToggleOption }) {
  const single = question.type === 'single';
  /** 整行点击：落在链接或按钮上的那次不切勾选（那是跳转，不是选这一项）。
   * @param {import('react').MouseEvent<HTMLElement>} event - 这次点击。 */
  const select = (event) => {
    if (!selectsOnClick(locked, event.target)) return;
    onToggleOption(question, option.label);
  };
  return (
    <div
      className={single ? 'dsg-option dsg-optionSingle' : 'dsg-option'}
      data-checked={String(checked)}
      onClick={select}
    >
      <input
        className="dsg-optionInput"
        type="checkbox"
        checked={checked}
        disabled={locked}
        onChange={locked ? () => {} : () => onToggleOption(question, option.label)}
      />
      <span className="dsg-optionControl">
        {checked && !single ? <IconCheckOutlineRegular size={13} /> : null}
      </span>
      <div className="dsg-optionBody">
        <div className="dsg-optionLine">
          <div className="dsg-optionText">
            <MarkdownText text={option.label} labels={markdownLabels} variant="compact" />
          </div>
          {option.recommended ? <Tag tone="info" className="dsg-badge">{t('row.recommended')}</Tag> : null}
        </div>
        {option.description === undefined ? null : (
          <div className="dsg-optionDescription">
            <MarkdownText text={option.description} labels={markdownLabels} variant="compact" />
          </div>
        )}
      </div>
    </div>
  );
}
