import { useState } from 'react';
import type { ReactElement } from 'react';
import {
  IconChevronDownOutlineRegular,
  MarkdownDelegateProvider,
  MarkdownText,
  TextShimmer,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type { MarkdownLabels } from '@deepseek-ai/dsh-client-ui-primitives';
import type { OpenFileOptions } from '@deepseek-ai/dsh-client-ui-chat/client';
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import type { SyncedConfig } from '@deepseek-ai/dsh-client-config/types';
import { NOTIFY_TOOL_NAME, normalizeSummaryRender, type SummaryRender } from '../shared/config.js';
import type { PluginConfig } from '../config.js';
import { DEFAULT_CLIENT_CONFIG } from './config.js';
import { NS } from './locales.js';
import { formatClock, titleOf, type NotifyCardData } from './row-model.js';


export type CardHooks = Pick<SyncedConfig<PluginConfig>,
  'collapsible' | 'summaryOnly' | 'summaryRender' | 'bodyExpandedByDefault' | 'showTime'>;
export type CardConfigProps = InjectFace<{ hooks: CardHooks }>;

export interface NotifyCardPresentation {
  readonly collapsible: boolean;
  readonly summaryOnly: boolean;
  readonly summaryRender: SummaryRender;
  readonly bodyExpandedByDefault: boolean;
  readonly showTime: boolean;
}

type NotifyCardViewProps = {
  readonly data: NotifyCardData;
  readonly openFile: (path: string, options?: OpenFileOptions) => void;
  readonly t: PropsLocale<typeof NS>['t'];
  readonly presentation: NotifyCardPresentation;
};

type NotifyCardProps = Omit<NotifyCardViewProps, 'presentation'> & {
  readonly config: CardConfigProps;
};

function markdownLabels(t: NotifyCardViewProps['t']): MarkdownLabels {
  return {
    code: { copyLabel: t('markdown.copy'), copiedLabel: t('markdown.copied') },
    footnotes: t('markdown.footnotes'),
  };
}

export function NotifyCardView({ data, openFile, t, presentation }: NotifyCardViewProps): ReactElement {
  const { collapsible: collapsibleByConfig, summaryOnly, summaryRender, bodyExpandedByDefault, showTime } = presentation;
  const [open, setOpen] = useState<boolean | null>(null);
  const settled = data.settled;
  const stateLabel = <span className="dsh-notify-sr-only" role="status">{t(settled ? 'row.settled' : 'row.preparing')}</span>;

  if (data.failure !== undefined) {
    return (
      <div className="dsh-notify-failure" data-tool={NOTIFY_TOOL_NAME} data-state="error">
        <strong>{t('row.failed')}</strong>
        {data.failure.detail.length === 0 ? null : <div>{data.failure.detail}</div>}
      </div>
    );
  }

  const title = titleOf({ title: data.title, message: data.message }, t('row.fallbackTitle'));
  const time = showTime ? formatClock(data.time) : null;
  const titleNode = settled ? title : <TextShimmer active>{title}</TextShimmer>;

  if (summaryOnly && summaryRender === 'prose') {
    return (
      <div
        className="dsh-notify-prose"
        data-tone="prose"
        data-tool={NOTIFY_TOOL_NAME}
        data-state={settled ? 'settled' : 'running'}
        aria-busy={settled ? undefined : true}
      >
        {stateLabel}
        <MarkdownDelegateProvider openFile={openFile}>
          <MarkdownText text={title} labels={markdownLabels(t)} />
        </MarkdownDelegateProvider>
      </div>
    );
  }

  const hasBody = !summaryOnly && data.message.trim().length > 0;
  const collapsible = collapsibleByConfig && hasBody;
  const expanded = collapsible ? open ?? bodyExpandedByDefault : true;

  return (
    <div
      className="dsh-notify-card"
      data-tool={NOTIFY_TOOL_NAME}
      data-state={settled ? 'settled' : 'running'}
      data-tone={summaryOnly ? summaryRender : undefined}
      data-collapsible={collapsible || undefined}
      aria-busy={settled ? undefined : true}
    >
      {stateLabel}
      <div className="dsh-notify-head">
        {collapsible ? (
          <button
            type="button"
            className="dsh-notify-toggle"
            aria-expanded={expanded}
            onClick={() => { setOpen(!expanded); }}
          >
            <span className="dsh-notify-dot" data-open={expanded || undefined} aria-hidden="true">
              <span className="dsh-notify-dot-idle" />
              <IconChevronDownOutlineRegular className="dsh-notify-chevron" size={14} />
            </span>
            <span className="dsh-notify-title">{titleNode}</span>
          </button>
        ) : (
          <>
            <span className="dsh-notify-dot" aria-hidden="true">
              <span className="dsh-notify-dot-idle" />
            </span>
            <span className="dsh-notify-title">{titleNode}</span>
          </>
        )}
        {time === null ? null : <span className="dsh-notify-time">{time}</span>}
      </div>
      {expanded && hasBody ? (
        <div className="dsh-notify-body">
          <MarkdownDelegateProvider openFile={openFile}>
            <MarkdownText text={data.message} labels={markdownLabels(t)} variant="compact" />
          </MarkdownDelegateProvider>
        </div>
      ) : null}
    </div>
  );
}

export function NotifyCard({
  data, openFile, t,
  config: { useCollapsible, useSummaryOnly, useSummaryRender, useBodyExpandedByDefault, useShowTime },
}: NotifyCardProps): ReactElement {
  const collapsible = useCollapsible(value => value ?? DEFAULT_CLIENT_CONFIG.collapsible);
  const summaryOnly = useSummaryOnly(value => value ?? DEFAULT_CLIENT_CONFIG.summaryOnly);
  const summaryRender = normalizeSummaryRender(
    useSummaryRender(value => value ?? DEFAULT_CLIENT_CONFIG.summaryRender),
  );
  const bodyExpandedByDefault = useBodyExpandedByDefault(value => value ?? DEFAULT_CLIENT_CONFIG.bodyExpandedByDefault);
  const showTime = useShowTime(value => value ?? DEFAULT_CLIENT_CONFIG.showTime);
  return (
    <NotifyCardView
      data={data}
      openFile={openFile}
      t={t}
      presentation={{ collapsible, summaryOnly, summaryRender, bodyExpandedByDefault, showTime }}
    />
  );
}
