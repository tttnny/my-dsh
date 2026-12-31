import { useState } from 'react';
import type { ReactElement } from 'react';
import {
  DisclosureRow,
  MarkdownDelegateProvider,
  MarkdownText,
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
  'collapsible' | 'summaryRender' | 'bodyExpandedByDefault' | 'showTime'>;
export type CardConfigProps = InjectFace<{ hooks: CardHooks }>;

export interface NotifyCardPresentation {
  readonly collapsible: boolean;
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
  const { collapsible: collapsibleByConfig, summaryRender, bodyExpandedByDefault, showTime } = presentation;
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

  const summary = (data.format ?? 'structured') === 'summary';
  const title = titleOf({ title: data.title, message: data.message }, t('row.fallbackTitle'));
  const time = showTime ? formatClock(data.time) : null;

  if (summary && summaryRender === 'prose') {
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

  const hasBody = !summary && data.message.trim().length > 0;
  const collapsible = collapsibleByConfig && hasBody;
  const expanded = collapsible ? open ?? bodyExpandedByDefault : true;

  return (
    <div
      className="dsh-notify-card"
      data-tool={NOTIFY_TOOL_NAME}
      data-state={settled ? 'settled' : 'running'}
      data-tone={summary ? summaryRender : undefined}
      aria-busy={settled ? undefined : true}
    >
      {stateLabel}
      <DisclosureRow
        className="dsh-notify-disclosure"
        rowClassName="dsh-notify-disclosure-row"
        titleClassName="dsh-notify-title"
        chevronClassName="dsh-notify-chevron"
        icon={<span className="dsh-notify-dot" aria-hidden="true" />}
        title={title}
        running={!settled}
        open={hasBody && expanded}
        expandable={collapsible}
        onToggle={() => { setOpen(!expanded); }}
        expandOnRowClick={collapsible}
        headerAccessory={time === null ? undefined : <span className="dsh-notify-time">{time}</span>}
      >
        {hasBody ? (
          <div className="dsh-notify-body">
            <MarkdownDelegateProvider openFile={openFile}>
              <MarkdownText text={data.message} labels={markdownLabels(t)} variant="compact" />
            </MarkdownDelegateProvider>
          </div>
        ) : null}
      </DisclosureRow>
    </div>
  );
}

export function NotifyCard({
  data, openFile, t,
  config: { useCollapsible, useSummaryRender, useBodyExpandedByDefault, useShowTime },
}: NotifyCardProps): ReactElement {
  const collapsible = useCollapsible(value => value ?? DEFAULT_CLIENT_CONFIG.collapsible);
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
      presentation={{ collapsible, summaryRender, bodyExpandedByDefault, showTime }}
    />
  );
}
