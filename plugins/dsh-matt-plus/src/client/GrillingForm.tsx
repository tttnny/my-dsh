import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { MouseEvent, ReactNode } from 'react';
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
  type Answer,
  type AnswerTable,
  type ChatSnapshotLike,
  type FormState,
  type Question,
  type QuestionOption,
} from '../form-model.js';
import { formAtTurn, legacyRepliesFromWindow } from '../form-history.ts';
import { carriedAnswers, createFormSession, initialFormAnswers } from '../form-session.js';
import { planComposerImport, readComposerDraft } from './composer-import.ts';

type Translate = (key: string, params?: Record<string, unknown>) => string;
type ConversationSnapshot = { views: { get: (name: string) => unknown } };
type DraftSpan = { start: number; end: number; draftRev: number };

interface FormSessionProps {
  sessionId: unknown;
  t: Translate;
  useInput: <T>(selector: (state: { draft: string; draftRev: number; phase: string }) => T) => T;
  inputActions: {
    captureInsertion: () => DraftSpan;
    insertText: (text: string, span: DraftSpan) => boolean;
  };
}

interface TailProps extends FormSessionProps {
  turn: { turn: unknown; end?: { seq?: unknown } };
  useConversation: (selector: (snapshot: ConversationSnapshot) => unknown) => unknown;
  openFile?: (path: string) => void;
  forkAt?: (seq: number) => Promise<unknown>;
  eventSource?: { subscribe: (fn: () => void) => () => void; getSnapshot: () => unknown };
  useSession?: (selector: (state: { openState: string }) => boolean) => boolean;
}

interface RowProps {
  block: unknown;
  toolName: string;
  t: Translate;
  inspect?: () => void;
}

interface GrillingFormProps extends FormSessionProps {
  model: { state: FormState; questions: Question[] };
  toolName: string;
  callId: unknown;
  replacedCallId: unknown;
  carried: AnswerTable | undefined;
  replyText: string | undefined;
  superseded: boolean;
  forkSeq: number | undefined;
  openFile?: (path: string) => void;
  forkAt?: (seq: number) => Promise<unknown>;
}

interface MarkdownLabelsLike {
  code: { copyLabel: string; copiedLabel: string };
  footnotes: string;
}

interface QuestionListProps {
  questions: Question[];
  answers: AnswerTable;
  locked: boolean;
  t: Translate;
  markdownLabels: MarkdownLabelsLike;
  onToggleOption: (question: Question, label: string) => void;
  onCustom: (question: Question, custom: string) => void;
}

interface OptionListProps extends Omit<QuestionListProps, 'questions' | 'answers'> {
  question: Question;
  answer: Answer | undefined;
}

interface OptionRowProps extends Omit<OptionListProps, 'answer' | 'onCustom'> {
  option: QuestionOption;
  checked: boolean;
}

const emptyEventSource = { subscribe: () => () => {}, getSnapshot: () => undefined };

export function GrillingFormTail({ turn, sessionId, t, useInput, useConversation, inputActions, openFile, forkAt, eventSource, useSession }: TailProps): ReactNode {
  const source = eventSource ?? emptyEventSource;
  const eventWindow = useSyncExternalStore(
    (listener) => source.subscribe(listener), () => source.getSnapshot(), () => source.getSnapshot(),
  );
  const open = useSession?.((state) => state.openState === 'open') ?? false;
  const chat = useConversation((snapshot) => snapshot.views.get('chat')) as ChatSnapshotLike | undefined;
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

export function GrillingFormRow({ block, toolName, t, inspect }: RowProps): ReactNode {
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

function useMarkdownLabels(t: Translate): MarkdownLabelsLike {
  return useMemo(() => ({
    code: { copyLabel: t('row.copyCode'), copiedLabel: t('row.copiedCode') },
    footnotes: t('row.footnotes'),
  }), [t]);
}

function GrillingForm({ model, toolName, callId, replacedCallId, carried, sessionId, t, useInput, inputActions, replyText, superseded, forkSeq, openFile, forkAt }: GrillingFormProps): ReactNode {
  const draft = useInput((state) => state.draft);
  const draftRev = useInput((state) => state.draftRev);
  const phase = useInput((state) => state.phase);
  const markdownLabels = useMarkdownLabels(t);

  const [storedAnswers, setStoredAnswers] = useState(
    () => initialFormAnswers({ sessionId, callId, storage: storageOf(), carried: undefined }),
  );
  const forkInFlight = useRef(false);
  const [forkStatus, setForkStatus] = useState('idle');
  const [importFailed, setImportFailed] = useState(false);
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
  const { readOnly, answers, draftState, importInto } = session;
  const importState = draftState === 'current' && importInto(draft) !== draft ? 'stale' : draftState;
  const imported = importState === 'current';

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

  const toggleOption = (question: Question, label: string) => setStoredAnswers(session.toggle(question.id, label));
  const writeCustom = (question: Question, custom: string) => setStoredAnswers(session.setCustom(question.id, custom));
  const onImport = (event: MouseEvent<HTMLButtonElement>) => {
    if (readOnly || imported) return;
    if (phase === 'plain' || phase === 'claimed') {
      try {
        const { draftRev: currentRev } = inputActions.captureInsertion();
        if (currentRev === draftRev) {
          const composer = readComposerDraft(event.currentTarget, sessionId);
          const edit = composer === undefined || (phase === 'claimed' && !composer.leadingCommand)
            ? undefined : planComposerImport(draft, composer.detect, importInto, composer.leadingCommand);
          if (edit === 'unchanged' || (edit !== undefined && inputActions.insertText(edit.text, {
            start: edit.start, end: edit.end, draftRev,
          }))) {
            setImportFailed(false);
            return;
          }
        }
      } catch {}
    }
    setImportFailed(true);
  };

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
      {readOnly ? null : (<>
        <span className="dsg-importStatus" role="status">
          {importFailed && !imported ? t('row.importFailed') : ''}
        </span>
        <Button
          className="dsg-import"
          variant="outline"
          size="sm"
          icon={imported ? <IconCheckOutlineRegular /> : <IconDownloadOutlineRegular />}
          onClick={onImport}
          disabled={imported}
        >
          {t(importLabelKey(importState))}
        </Button>
      </>)}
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

function importLabelKey(draftState: string): string {
  if (draftState === 'current') return 'row.imported';
  if (draftState === 'stale') return 'row.updateImport';
  return 'row.import';
}

function questionsAnswered(questions: Question[], answers: AnswerTable): number {
  return questions.filter((question) => answerItems(answers[question.id]).length > 0).length;
}

function storageOf() {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function QuestionList({ questions, answers, locked, t, markdownLabels, onToggleOption, onCustom }: QuestionListProps): ReactNode {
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

function OptionList({ question, answer, locked, t, markdownLabels, onToggleOption, onCustom }: OptionListProps): ReactNode {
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

function OptionRow({ question, option, checked, locked, t, markdownLabels, onToggleOption }: OptionRowProps): ReactNode {
  const single = question.type === 'single';
  const select = (event: MouseEvent<HTMLElement>) => {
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
