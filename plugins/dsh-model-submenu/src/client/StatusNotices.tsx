import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import css from './ModelOptions.module.css'

export interface LoadNoticesProps extends PropsLocale<'modelSubmenu'> {
  readonly state: Pick<ModelDirectoryState, 'status' | 'error'>
  readonly failures: ModelDirectoryState['failures']
  readonly onReload: () => void
}


export function LoadNotices({ state, failures, onReload, t }: LoadNoticesProps) {
  const failed = state.error !== null && state.status === 'error'
  return <>
    {state.status === 'loading' && <div className={css.notice}>{t('status.loading')}</div>}
    {failed && (
      <div className={css.notice}>
        <span>{t('status.failed', { message: state.error ?? '' })}</span>
        <button type="button" className={css.retry} onClick={onReload}>{t('action.reload')}</button>
      </div>
    )}
    {failures.map((failure) => (
      <div className={css.notice} key={failure.id}>
        <span>{t('status.providerFailed', { name: failure.name, message: failure.message })}</span>
        <button type="button" className={css.retry} onClick={onReload}>{t('action.reload')}</button>
      </div>
    ))}
  </>
}
