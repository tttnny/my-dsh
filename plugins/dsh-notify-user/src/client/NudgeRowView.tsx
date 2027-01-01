import { useState } from 'react';
import type { ReactElement } from 'react';
import { DisclosureRow, IconContextInjectionOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type {} from '@deepseek-ai/dsh-client-ui-chat/client';
import { NS } from './locales.js';

type NudgeRowViewProps = PropsRuntime<'conversation.chat.node', 'notify-user-nudge'>
  & PropsLocale<typeof NS>;

export function NudgeRowView({ node, t }: NudgeRowViewProps): ReactElement {
  const [open, setOpen] = useState(false);
  const { count, manual, text } = node.data;
  const summary = manual
    ? t('nudge.manual')
    : count === undefined
      ? t('nudge.summaryGeneric')
      : t('nudge.summary', { count });
  return (
    <DisclosureRow
      className="dsh-notify-nudge"
      rowClassName="dsh-notify-nudge-row"
      titleClassName="dsh-notify-nudge-title"
      chevronClassName="dsh-notify-nudge-chevron"
      icon={<IconContextInjectionOutlineRegular size={14} />}
      title={t('nudge.rowTitle')}
      collapsedContent={(
        <>
          <span className="dsh-notify-nudge-sep" aria-hidden="true" />
          <span className="dsh-notify-nudge-summary">{summary}</span>
        </>
      )}
      keepContentWhenOpen
      open={open}
      expandable
      expandOnRowClick
      onToggle={() => { setOpen(!open); }}
    >
      <div className="dsh-notify-nudge-body">
        <pre className="dsh-notify-nudge-text">{text}</pre>
      </div>
    </DisclosureRow>
  );
}
