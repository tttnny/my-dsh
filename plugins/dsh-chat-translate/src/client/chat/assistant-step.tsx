/**
 * 助手行渲染器：经 keyed slot `conversation.chat.node`（key `assistant-step`）
 * 替换宿主默认的行渲染。
 *
 * 接管换来两件事——
 * 1. 正文块从数据层拿**原始 markdown**（`AssistantBlock.text`），译文同样按
 *    markdown 交给宿主公开基线组件 `MarkdownText` 重渲染：格式保真由官方
 *    渲染器负责，本文件不产生任何自拼 markup。
 * 2. 「翻成了没有」是渲染状态：落定、开关开启、进入视口后逐行首跑；成功的块
 *    （包括模型认为原样最好的块）换成中文渲染，失败的块保持原文。
 *
 * 正文左缘不画任何东西，正文排版与宿主默认逐字一致。可点的只有左缘之外的两样：
 * 成功块的译文/原文切换归一条 10px 透明窄带（正文一个像素都不占），失败块的补跑
 * 归一个真的 ↻ 按钮（浮在正文左侧的空隙里）。鼠标停在窄带上时，**光标右边**出
 * 一条气泡报出此刻能做的动作（读译文时「查看原文」，反之亦然），气泡跟着光标在
 * 带子上移动，鼠标离开带子就收起。正文整块不是点击目标，所以单击落字、拖选复制
 * 都不会误触。补跑在途时 ↻ 原位转圈、暂不可重复点。
 *
 * 整行接管：除正文外的行内容由本文件按宿主的分支自己画——reasoning 行走折叠
 * （含 Turn-process 隐藏与 beforematch 揭示）、连续 image 组经
 * `conversation.images.content` Factory 渲染、未知块落 JsonBlock、tool-call 在
 * 助手行内跳过（工具行由宿主独立渲染）、中断前缀行尾带「已停止」。宿主
 * `conversation.chat.reasoning.body` 与 `conversation.chat.message.images` 两个
 * 单槽上的扩展因此不参与本行。props 形状是宿主 contract 的结构性镜像：值边
 * 不跨包（客户端 bundle 纯净门禁），类型注释指明对应声明。
 * 本渲染器抛错时按 keyed slot 的退位语义退出该 cell，宿主原渲染器回位。
 */
import * as React from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { ReactElement, ReactNode } from 'react';
import {
  DisclosureRow,
  IconRefreshOutlineRegular,
  IconThinkOutlineRegular,
  JsonBlock,
  MarkdownText,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type {
  MarkdownCodeLabels,
  MarkdownFileMentions,
  MarkdownLabels,
  MarkdownPathImages,
} from '@deepseek-ai/dsh-client-ui-primitives';
import { settingsStore } from '../settings/store.ts';
import { growingTailIndex, planAssistantRow } from './row-plan.ts';
import type { ChannelState } from './row-plan.ts';
import { isConclusionRow } from './conclusion.ts';
import { isCleanHotspotClick } from './click-guard.ts';
import { hideHintBubble, placeHintBubble } from './hint-bubble.ts';
import { rowCopy } from '../locales.ts';
import type { AssistantBlockLike } from './row-plan.ts';
import type { ProseMark } from './styles.ts';
import {
  HINT_BUBBLE_CLASS,
  HOTSPOT_CLASS,
  PROSE_BASE_CLASS,
  RETRY_BUSY_ATTR,
  RETRY_CLASS,
  RETRY_SPIN_CLASS,
  proseAction,
  proseClassNames,
} from './styles.ts';
import { chatTranslate, sameTexts } from './translate-store.ts';
import type { BlockFailKind, ChatTranslateStore } from './translate-store.ts';


interface DisclosureState {
  readonly expanded: boolean;
  readonly setExpanded: (open: boolean) => void;
  readonly toggle: () => void;
}

interface PresentationLike {
  readonly settledReasoningPreview: boolean;
  readonly foldedReplies: 'all' | 'final';
}

interface NodeDataLike {
  readonly status: 'running' | 'settled' | 'interrupted';
  readonly turn: number;
  readonly step: number;
  readonly blocks: readonly AssistantBlockLike[];
  readonly finalNode?: { readonly seq: number; readonly messageId?: string };
}

interface TurnProcessLike {
  readonly foldable: boolean;
  readonly open: boolean;
  readonly spec: { readonly answerStep: number | null; readonly inlineReasoning: boolean };
  readonly setOpen: (open: boolean) => void;
}

export interface AssistantStepProps {
  readonly store?: RowTranslateStore;
  readonly sessionId?: string;
  readonly node: {
    readonly data: NodeDataLike;
    readonly location?: {
      readonly kind?: string;
      readonly turn?: { readonly status?: string; readonly steps?: readonly { readonly step: number }[] };
    };
    readonly anchorSeq?: number;
  };
  readonly groupPart?: string;
  readonly useDisclosure: () => DisclosureState;
  readonly useTurnData: (key: string) => unknown;
  readonly turnProcess?: TurnProcessLike;
  readonly openFile: (path: string, options?: { line?: number }) => void;
  readonly renderFactorySlot?: (name: string, props: Record<string, unknown>) => ReactNode;
  readonly loadImage?: unknown;
  readonly fileMentions?: (owner: unknown) => MarkdownFileMentions | undefined;
  readonly usePresentation: <R>(select: (policy: PresentationLike) => R) => R;
  readonly useGroupAction?: GroupActionLike;
  readonly t: (key: string, params?: Record<string, unknown>) => string;
}

type GroupActionLike = (hidden: boolean, reveal: () => void) => React.RefObject<HTMLDivElement | null>;


const thinkIcon = (): ReactElement => React.createElement(IconThinkOutlineRegular, { size: 14 });

function markdownLabels(t: (key: string, params?: Record<string, unknown>) => string): MarkdownLabels {
  return {
    code: {
      copyLabel: t('copy'),
      copiedLabel: t('copied'),
      toolbarLabels: {
        codeLabel: t('codeBlock.title'),
        wrapLabel: t('codeBlock.wrap'),
        unwrapLabel: t('codeBlock.unwrap'),
      },
    } as MarkdownCodeLabels,
    footnotes: t('markdown.footnotes'),
  };
}

function isWindowsStylePath(value: string): boolean {
  return /^[A-Za-z]:[/\\]/.test(value) || value.startsWith('\\\\');
}

function isAbsoluteWorkspacePath(path: string): boolean {
  return path.startsWith('/') || isWindowsStylePath(path);
}

function fileMediaUrl(base: string, path: string): string | undefined {
  if ((!/^https?:/u.test(base) && !base.startsWith('dsh-app://app/')) || !isAbsoluteWorkspacePath(path)) return void 0;
  if (/^[/\\]{2}/u.test(path) || /[\u0000-\u001f\u007f]/u.test(path)) return void 0;
  return new URL(`api/file?path=${encodeURIComponent(path)}`, base).href;
}

function localPathMediaUrl(base: string, value: string): string | undefined {
  let path: string;
  try {
    path = decodeURIComponent(value.split(/[?#]/u)[0] ?? '');
  } catch {
    return void 0;
  }
  return fileMediaUrl(base, path);
}

function firstLine(text: string): string {
  const newline = text.indexOf('\n');
  return newline === -1 ? text : text.slice(0, newline);
}

function latestCompletedParagraphFirstLine(text: string): string {
  let summary = '';
  let paragraphStart = 0;
  const separator = /\r?\n(?:[\t ]*\r?\n)+/g;
  for (;;) {
    const nextParagraph = separator.exec(text);
    const paragraphEnd = nextParagraph === null ? text.length : nextParagraph.index + nextParagraph[0].indexOf('\n');
    const newline = text.indexOf('\n', paragraphStart);
    if (newline !== -1 && newline <= paragraphEnd) {
      const candidate = text.slice(paragraphStart, newline).trim();
      if (candidate !== '') summary = candidate;
    }
    if (nextParagraph === null) return summary;
    paragraphStart = nextParagraph.index + nextParagraph[0].length;
  }
}

function useSearchableHidden(hidden: boolean, reveal: () => void): React.RefObject<HTMLDivElement | null> {
  const ref = React.useRef<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    if (hidden && element.contains(element.ownerDocument.activeElement)) {
      reveal();
      return;
    }
    if (hidden) element.setAttribute('hidden', 'until-found');
    else element.removeAttribute('hidden');
  }, [hidden, reveal]);
  React.useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    element.addEventListener('beforematch', reveal);
    return () => {
      element.removeEventListener('beforematch', reveal);
    };
  }, [reveal]);
  return ref;
}

function useFallbackGroupAction(hidden: boolean, reveal: () => void): React.RefObject<HTMLDivElement | null> {
  return useSearchableHidden(hidden, reveal);
}

const subscribeSettings = (listener: () => void): (() => void) => settingsStore.subscribe(listener);

export type RowTranslateStore = Pick<ChatTranslateStore, 'ensure' | 'getState' | 'getVersion' | 'getGeneration' | 'subscribe'>;

function useSettledInView(ref: React.RefObject<HTMLElement | null>, armed: boolean): boolean {
  const noObserver = typeof IntersectionObserver === 'undefined';
  const [inView, setInView] = useState<boolean>(noObserver);
  useEffect(() => {
    if (noObserver || !armed) return;
    const element = ref.current;
    if (element === null) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setInView(entries.some((entry) => entry.isIntersecting));
      },
      { rootMargin: '150px' }
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [armed, noObserver, ref]);
  return inView;
}


interface ReasoningRowProps {
  text: string;
  running: boolean;
  usePresentation: <R>(select: (policy: PresentationLike) => R) => R;
  useDisclosure: () => DisclosureState;
  t: (key: string, params?: Record<string, unknown>) => string;
}

const ReasoningRow = memo(function ReasoningRow({
  text,
  running,
  usePresentation,
  useDisclosure,
  t,
}: ReasoningRowProps): ReactElement {
  const { expanded, toggle } = useDisclosure();
  const labels = useMemo(() => markdownLabels(t), [t]);
  const summaryText = running ? latestCompletedParagraphFirstLine(text) : firstLine(text);
  const summary = useMemo(() => summaryText.replaceAll('**', ''), [summaryText]);
  const preview = usePresentation(
    (policy) => !expanded && summary !== '' && (running || policy.settledReasoningPreview)
  );
  const collapsedContent = useMemo(
    () =>
      React.createElement(
        React.Fragment,
        null,
        React.createElement('span', { className: 'dsh-ct-think-separator', 'aria-hidden': true }),
        React.createElement(
          'span',
          { className: 'dsh-ct-think-summary', 'data-streaming': running || void 0 },
          React.createElement('span', { className: 'dsh-ct-think-summary-text' }, summary)
        )
      ),
    [running, summary]
  );
  const content = useMemo(
    () =>
      expanded
        ? React.createElement(
            'div',
            { className: 'dsh-ct-think-body' },
            React.createElement(MarkdownText, { text, streaming: running, labels, variant: 'compact' })
          )
        : void 0,
    [expanded, labels, running, text]
  );
  return React.createElement(
    'div',
    {
      className: 'dsh-ct-think-root',
      'data-variant': 'think',
      'data-state': running ? 'running' : 'ok',
      'data-expanded': expanded || void 0,
      'data-preview': preview || void 0,
    },
    running && React.createElement('span', { className: 'dsh-ct-visually-hidden' }, t('row.running')),
    React.createElement(
      DisclosureRow,
      {
        rowClassName: 'dsh-ct-think-row',
        leadingClassName: 'dsh-ct-think-leading',
        titleClassName: 'dsh-ct-think-title',
        chevronClassName: 'dsh-ct-think-chevron',
        icon: thinkIcon(),
        title: t('message.think'),
        open: expanded,
        expandable: true,
        expandOnRowClick: true,
        onToggle: toggle,
        collapsedContent,
      },
      content
    )
  );
});


interface ProseBlockProps {
  text: string;
  translated: string | null;
  mark: ProseMark;
  showingOriginal: boolean;
  fail: string | null;
  failKind: BlockFailKind | null;
  retryBusy: boolean;
  onToggle: () => void;
  onRetry: () => void;
  streaming: boolean;
  labels: MarkdownLabels;
  mentions: MarkdownFileMentions | undefined;
  pathImages: MarkdownPathImages;
  textInteractionSource: boolean;
}

function ProseBlock({
  text,
  translated,
  mark,
  showingOriginal,
  fail,
  failKind,
  retryBusy,
  onToggle,
  onRetry,
  streaming,
  labels,
  mentions,
  pathImages,
  textInteractionSource,
}: ProseBlockProps): ReactElement {
  const action = proseAction(mark);
  const source = mark === 'translated' && !showingOriginal ? (translated as string) : text;
  const copy = rowCopy();
  const className = proseClassNames(mark) ?? PROSE_BASE_CLASS;
  const hintRef = useRef<HTMLSpanElement | null>(null);

  const showHint = (event: { clientX: number; clientY: number }): void => {
    const bubble = hintRef.current;
    if (bubble === null) return;
    placeHintBubble(bubble, event, { width: window.innerWidth, height: window.innerHeight });
  };

  const hideHint = (): void => {
    hideHintBubble(hintRef.current);
  };

  const hotspotButton =
    action !== 'toggle'
      ? null
      : React.createElement('button', {
          type: 'button',
          className: HOTSPOT_CLASS,
          'aria-label': showingOriginal ? copy.toggleToTranslatedAria : copy.toggleToOriginalAria,
          tabIndex: 0,
          onMouseEnter: (event: React.MouseEvent<HTMLButtonElement>) => showHint(event),
          onMouseMove: (event: React.MouseEvent<HTMLButtonElement>) => showHint(event),
          onMouseLeave: hideHint,
          onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            onToggle();
          },
          onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
            if (
              isCleanHotspotClick(
                { target: event.target as unknown, currentTarget: event.currentTarget as unknown },
                typeof window === 'undefined' ? undefined : window
              )
            ) {
              onToggle();
            }
          },
        });

  const hint =
    action !== 'toggle'
      ? null
      : createPortal(
          React.createElement(
            'span',
            { ref: hintRef, className: HINT_BUBBLE_CLASS, 'aria-hidden': true },
            showingOriginal ? copy.hotspotShowTranslation : copy.hotspotShowOriginal
          ),
          document.body
        );

  const retryButton = React.createElement(
    'button',
    {
      type: 'button',
      className: RETRY_CLASS,
      'aria-label': retryBusy ? copy.retryBusyAria(fail) : copy.retryAria(fail),
      ...(retryBusy ? { [RETRY_BUSY_ATTR]: 'true' } : {}),
      tabIndex: 0,
      onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (!retryBusy) onRetry();
      },
      onClick: retryBusy
        ? void 0
        : () => {
            onRetry();
          },
    },
    React.createElement(
      'span',
      { className: RETRY_SPIN_CLASS, 'aria-hidden': true },
      React.createElement(IconRefreshOutlineRegular, { size: 10 })
    )
  );

  const retry =
    action !== 'retry' || failKind !== 'channel'
      ? null
      : React.createElement(Tooltip, {
          label: () => copy.failTitle(fail),
          side: 'top',
          portal: true,
          children: retryButton as Parameters<typeof Tooltip>[0]['children'],
        });

  return React.createElement(
    'div',
    { className },
    retry,
    failKind === 'not-configured' &&
      React.createElement('div', { className: 'dsh-ct-unconfigured' }, copy.notConfiguredHint(fail)),
    hotspotButton,
    hint,
    React.createElement(MarkdownText, {
      text: source,
      streaming,
      labels,
      fileMentions: mentions,
      pathImages,
      textInteractionSource,
    })
  );
}


export const AssistantStepView = memo(function AssistantStepView(props: AssistantStepProps): ReactElement | null {
  const { store, node, groupPart, useDisclosure, useTurnData, turnProcess, openFile, renderFactorySlot, loadImage, fileMentions, usePresentation, useGroupAction, t } = props;
  const groupAction: GroupActionLike = typeof useGroupAction === 'function' ? useGroupAction : useFallbackGroupAction;
  const data = node.data;
  const streaming = data.status === 'running';
  const interrupted = data.status === 'interrupted';
  const translate = store ?? chatTranslate;
  const subscribeStore = useCallback(
    (listener: () => void): (() => void) => translate.subscribe(listener),
    [translate]
  );

  const enabled = useSyncExternalStore(subscribeSettings, () => settingsStore.getState().committed.enabled);
  const aiConfigured = useSyncExternalStore(
    subscribeSettings,
    () => settingsStore.getState().committed.aiConfigured
  );
  useSyncExternalStore(subscribeStore, () => translate.getVersion());
  const generation = translate.getGeneration();

  const channel: ChannelState = !enabled ? 'off' : aiConfigured ? 'ready' : 'unconfigured';
  const anchor = `a${node.anchorSeq ?? `t${data.turn}:s${data.step}`}`;
  const rowKey = props.sessionId === undefined ? anchor : JSON.stringify([props.sessionId, anchor]);

  const labels = useMemo(() => markdownLabels(t), [t]);
  const pathImages = useMemo<MarkdownPathImages>(
    () => ({ resolve: (value: string) => localPathMediaUrl(document.baseURI, value) }),
    []
  );

  const turn = node.location?.kind === 'turn' || node.location?.kind === 'step' ? node.location.turn : undefined;
  const tail = useTurnData('turn-tail') as
    | { closing?: { finalNode?: { seq: number } } }
    | undefined;
  const owner = useMemo(() => {
    if (turn?.status !== 'closed' || data.finalNode === void 0) return void 0;
    if (tail?.closing?.finalNode?.seq !== data.finalNode.seq) return void 0;
    return { turn, seq: data.finalNode.seq, openFile };
  }, [data.finalNode, openFile, tail, turn]);
  const mentions = useMemo(
    () => (owner === void 0 || typeof fileMentions !== 'function' ? void 0 : fileMentions(owner)),
    [fileMentions, owner]
  );

  const blocks = useMemo(() => data.blocks ?? [], [data.blocks]);

  const turnSteps = turn?.steps?.map((entry) => entry.step);
  const conclusion = isConclusionRow({
    status: data.status,
    step: data.step,
    blocks,
    answerStep: turnProcess?.spec.answerStep,
    turnSteps,
  });

  const plan = useMemo(
    () =>
      planAssistantRow({
        blocks,
        streaming,
        interrupted,
        groupPart,
        channel,
        outcomes: undefined,
        conclusion,
      }),
    [blocks, streaming, interrupted, groupPart, channel, conclusion]
  );

  const frozenCount = useMemo(
    () => (streaming ? growingTailIndex(blocks, groupPart, { conclusion }) : plan.texts.length),
    [blocks, groupPart, conclusion, plan.texts.length, streaming]
  );

  const rootRef = useRef<HTMLDivElement | null>(null);
  const canTranslate = channel === 'ready';
  const inView = useSettledInView(rootRef, canTranslate && plan.entries !== null && frozenCount > 0);

  useEffect(() => {
    if (!canTranslate || !inView || plan.entries === null || frozenCount === 0) return;
    translate.ensure(rowKey, plan.texts, { frozen: frozenCount });
  }, [canTranslate, inView, rowKey, plan, frozenCount, translate, generation]);

  const [originalKeys, setOriginalKeys] = useState<ReadonlySet<number>>(() => new Set());

  const registered = translate.getState(rowKey);
  const rowState = registered !== undefined && sameTexts(registered.texts, plan.texts) ? registered : undefined;
  const displayed = useMemo(
    () =>
      planAssistantRow({
        blocks,
        streaming,
        interrupted,
        groupPart,
        channel,
        outcomes: rowState?.outcomes,
        frozen: rowState?.settledThrough ?? frozenCount,
        retrying: rowState?.retrying,
        originalKeys,
        conclusion,
      }),
    [blocks, streaming, interrupted, groupPart, channel, rowState, frozenCount, originalKeys, conclusion]
  );

  const keepReplies = usePresentation((policy) => policy.foldedReplies === 'all');
  const reasoningHidden =
    turnProcess !== void 0 &&
    turnProcess.foldable &&
    (keepReplies
      ? groupPart !== 'reasoning'
      : turnProcess.spec.answerStep === data.step && turnProcess.spec.inlineReasoning) &&
    !turnProcess.open;
  const revealProcess = useCallback(() => {
    turnProcess?.setOpen(true);
  }, [turnProcess]);

  const toggleBlock = useCallback((key: number) => {
    setOriginalKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const retryBlock = useCallback((textIndex: number) => {
    const outcome = rowState?.outcomes?.[textIndex];
    if (!canTranslate || outcome === null || outcome === undefined || outcome.ok || outcome.reason === 'not-configured') return;
    translate.ensure(rowKey, plan.texts, { frozen: frozenCount, retries: [textIndex] });
  }, [canTranslate, frozenCount, plan, rowKey, rowState, translate]);

  if (displayed.entries === null) return null;

  const last = blocks.length - 1;
  const textInteractionSource = data.status === 'settled' && data.finalNode?.messageId !== undefined;
  const rendered: ReactNode[] = [];
  for (const entry of displayed.entries) {
    switch (entry.type) {
      case 'prose':
        rendered.push(
          React.createElement(ProseBlock, {
            key: entry.key,
            text: entry.text,
            translated: entry.translated,
            mark: entry.mark,
            showingOriginal: entry.showingOriginal,
            fail: entry.fail,
            failKind: entry.failKind,
            retryBusy: entry.retryBusy,
            onToggle: () => toggleBlock(entry.key),
            onRetry: () => retryBlock(entry.textIndex),
            streaming,
            labels,
            mentions,
            pathImages,
            textInteractionSource,
          })
        );
        break;
      case 'reasoning':
        rendered.push(
          React.createElement(
            ProcessReasoning,
            {
              key: entry.key,
              hidden: reasoningHidden,
              reveal: revealProcess,
              useGroupAction: groupAction,
              children: React.createElement(ReasoningRow, {
                text: entry.text,
                running: streaming && entry.blockIndex === last,
                usePresentation,
                useDisclosure,
                t,
              }),
            }
          )
        );
        break;
      case 'images':
        rendered.push(
          React.createElement(React.Fragment, {
            key: entry.key,
          }, renderFactorySlot === void 0
            ? null
            : renderFactorySlot('conversation.images.content', {
              images: entry.attachments.map((attachment) => ({ attachment })),
              loadImage,
              align: 'start',
            }))
        );
        break;
      case 'unknown':
        rendered.push(
          React.createElement(JsonBlock, {
            key: entry.key,
            label: t('message.unknownBlock'),
            payload: entry.block,
            truncatedLabel: (total: number) => t('json.truncated', { total }),
          })
        );
        break;
      case 'stopped':
        rendered.push(React.createElement('span', { key: entry.key, className: 'dsh-ct-stopped' }, t('message.stopped')));
        break;
    }
  }

  return React.createElement(
    'div',
    { ref: rootRef, className: 'dsh-ct-root', 'data-streaming': streaming || void 0 },
    React.createElement('div', { className: 'dsh-ct-body' }, rendered)
  );
});

function ProcessReasoning(props: {
  hidden: boolean;
  reveal: () => void;
  useGroupAction: GroupActionLike;
  children: ReactNode;
}): ReactElement {
  const ref = props.useGroupAction(props.hidden, props.reveal);
  return React.createElement(
    'div',
    { ref, 'data-turn-process-inline': props.hidden || void 0 },
    props.children
  );
}
