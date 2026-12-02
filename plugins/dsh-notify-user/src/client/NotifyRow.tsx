import type { ReactElement } from 'react';
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import { NS } from './locales.js';
import { NotifyCard, type CardConfigProps } from './NotifyCard.js';
import { failureOf, readUpdate, type NotifyCardData } from './row-model.js';


type NotifyRowProps = ToolCallViewProps & PropsLocale<typeof NS> & CardConfigProps;

export function NotifyRow(props: NotifyRowProps): ReactElement {
  const { t } = props;
  const failure = props.phase === 'result' && props.block.isError
    ? failureOf(props.block.content, props.block.error)
    : undefined;
  const preparing = props.phase === 'preparing';
  const update = preparing || failure !== undefined ? { message: '' } : readUpdate(props.block);
  const data: NotifyCardData = {
    ...preparing ? { title: t('row.preparing') } : update.title === undefined ? {} : { title: update.title },
    message: update.message,
    time: props.block.time,
    settled: props.phase === 'result',
    ...failure === undefined ? {} : { failure },
  };
  return <NotifyCard data={data} config={props} openFile={props.openFile} t={t} seat="row" />;
}
