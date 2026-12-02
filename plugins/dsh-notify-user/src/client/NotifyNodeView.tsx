import type { ReactElement } from 'react';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type {} from '@deepseek-ai/dsh-client-ui-chat/client';
import { NS } from './locales.js';
import { NotifyCard, type CardConfigProps } from './NotifyCard.js';


type NotifyNodeViewProps = PropsRuntime<'conversation.chat.node', 'notify-user'>
  & PropsLocale<typeof NS>
  & CardConfigProps;

export function NotifyNodeView(props: NotifyNodeViewProps): ReactElement {
  const { node, openFile, t } = props;
  return <NotifyCard data={node.data} config={props} openFile={openFile} t={t} seat="node" />;
}
