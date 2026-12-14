import * as React from 'react';
import { Button, Modal, Tag, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import type { DispatchLogStage, DispatchLogStatus } from '../../server/types.ts';
import type { NS } from '../locales.ts';
import type { LogRow } from './store.ts';

export interface LogPanelProps {
  entries: readonly LogRow[];
  loaded: boolean;
  failed: boolean;
  loading: boolean;
  recovered: boolean;
  onRefresh: () => void;
  t: PropsLocale<typeof NS>['t'];
}

type Translate = LogPanelProps['t'];
type OutcomeFilter = 'all' | DispatchLogStatus;

const FILTERS = ['all', 'applied', 'kept', 'skipped'] as const satisfies readonly OutcomeFilter[];
const COLUMNS = ['result', 'reason', 'model', 'provider', 'effort', 'time', 'duration', 'details'] as const;
const RESULT_TONES = { applied: 'success', kept: 'neutral', skipped: 'outline' } as const;
const PHASES = ['eligibility', 'task', 'judge', 'preflight', 'apply'] as const satisfies readonly DispatchLogStage[];
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: 'short', timeStyle: 'medium' });

function outcome(entry: LogRow): DispatchLogStatus {
  return entry.status ?? (entry.typeId != null ? 'applied' : 'kept');
}

function matchedType(entry: LogRow): number | undefined {
  return entry.matchedTypeId ?? entry.typeId ?? undefined;
}

function reason(entry: LogRow, t: Translate): string {
  if (entry.reason !== undefined) return t(`reason.${entry.reason}`);
  const type = matchedType(entry);
  if (outcome(entry) === 'applied') {
    return type === undefined ? t('log.fixedModel') : t('log.matchedType').replace('{id}', String(type));
  }
  return t('log.reasonMissing');
}

function duration(ms: number, t: Translate): string {
  return t('ms').replace('{value}', String(ms));
}

function LogCell({ label, className, children }: {
  label: string;
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div role="cell" className={className === undefined ? 'dsh-judge-log-cell' : `dsh-judge-log-cell ${className}`}>
      <span className="dsh-judge-log-cell-label" aria-hidden="true">{label}</span>
      {children}
    </div>
  );
}

function detailType(entry: LogRow, t: Translate): string {
  const type = matchedType(entry);
  if (type !== undefined) return t('log.historicalType').replace('{id}', String(type));
  if (outcome(entry) === 'applied') return t('log.fixedModel');
  if (entry.typeDescription?.trim()) return t('log.typeNumberMissing');
  if (outcome(entry) === 'skipped' || entry.reason === 'no-match' || entry.reason === 'unmatched') {
    return t('log.detailUnmatched');
  }
  return t('log.detailMissing');
}

function LogDetails({ entry, t }: { entry: LogRow; t: Translate }): React.ReactElement {
  const taskText = entry.taskText;
  const phases = PHASES.flatMap((phase) => {
    const ms = entry.phaseTimingsMs?.[phase];
    return ms === undefined ? [] : [{ phase, ms }];
  });
  const hasType = matchedType(entry) !== undefined || entry.typeDescription !== undefined;
  const typeKey = entry.matchedTypeKey ?? entry.typeKey;

  return (
    <div className="dsh-judge-log-detail-body" role="region" aria-label={t('log.detailTitle')} tabIndex={0}>
      <dl className="dsh-judge-log-facts">
        <div>
          <dt>{t('log.detailReason')}</dt>
          <dd>{reason(entry, t)}</dd>
        </div>
        <div>
          <dt>{t('log.detailModel')}</dt>
          <dd>{entry.metrics?.judgeModel.trim() || t('log.detailMissing')}</dd>
        </div>
        <div>
          <dt>{t('log.detailType')}</dt>
          <dd>
            {detailType(entry, t)}
            {hasType && (
              <p className="dsh-judge-log-saved-text">
                {entry.typeDescription === undefined ? t('log.typeDescriptionMissing')
                  : entry.typeDescription.trim() || t('log.detailBlankType')}
              </p>
            )}
          </dd>
        </div>
        {typeKey !== undefined && (
          <div>
            <dt>{t('log.detailTypeKey')}</dt>
            <dd>{typeKey}</dd>
          </div>
        )}
        {entry.stage !== undefined && outcome(entry) !== 'applied' && (
          <div>
            <dt>{t('log.detailLastPhase')}</dt>
            <dd>{t(`log.phase.${entry.stage}`)}</dd>
          </div>
        )}
        <div>
          <dt>{t(entry.status === undefined ? 'log.column.duration' : 'log.totalDuration')}</dt>
          <dd>{duration(entry.latencyMs, t)}</dd>
        </div>
        <div>
          <dt>{t('log.detailTimings')}</dt>
          <dd>
            {phases.length === 0 ? t('log.detailMissing') : (
              <dl className="dsh-judge-log-phases">
                {phases.map(({ phase, ms }) => (
                  <div key={phase}>
                    <dt>{t(`log.phase.${phase}`)}</dt>
                    <dd>{duration(ms, t)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </dd>
        </div>
        <div>
          <dt>{t('log.detailTask')}</dt>
          <dd className="dsh-judge-log-saved-text">
            {taskText === undefined ? t('log.detailMissing')
              : taskText.trim() === '' ? t('log.detailBlankTask') : taskText}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function LogPanel({ entries, loaded, failed, loading, recovered, onRefresh, t }: LogPanelProps): React.ReactElement {
  const [filter, setFilter] = React.useState<OutcomeFilter>('all');
  const [detail, setDetail] = React.useState<LogRow | null>(null);
  const [copyResult, setCopyResult] = React.useState<{ kind: 'analysis' | 'json'; ok: boolean } | null>(null);
  const [copying, setCopying] = React.useState<'analysis' | 'json' | null>(null);
  const detailButton = React.useRef<HTMLButtonElement | null>(null);
  const records = entries.map((entry, index) => ({ entry, key: entry.id ?? `${entry.at}-${index}`, result: outcome(entry) }));
  const visible = filter === 'all' ? records : records.filter(({ result }) => result === filter);

  async function copyAnalysis(): Promise<void> {
    setCopying('analysis');
    setCopyResult(null);
    try {
      setCopyResult({ kind: 'analysis', ok: await writeClipboard(t('log.analysisPrompt')) });
    } catch {
      setCopyResult({ kind: 'analysis', ok: false });
    } finally {
      setCopying(null);
    }
  }

  async function copyJson(): Promise<void> {
    setCopying('json');
    setCopyResult(null);
    try {
      setCopyResult({ kind: 'json', ok: await writeClipboard(JSON.stringify(entries, null, 2)) });
    } catch {
      setCopyResult({ kind: 'json', ok: false });
    } finally {
      setCopying(null);
    }
  }

  return (
    <div className="dsh-judge-log-panel">
      <div className="dsh-judge-log-toolbar">
        <div className="dsh-judge-log-filters" role="group" aria-label={t('log.filterLabel')}>
          {FILTERS.map((choice) => (
            <Button
              key={choice}
              className="dsh-judge-log-filter"
              variant={choice === filter ? 'outline' : 'ghost'}
              size="sm"
              aria-pressed={choice === filter}
              onClick={() => setFilter(choice)}
            >
              {t(choice === 'all' ? 'log.filterAll' : `log.result.${choice}`)}
            </Button>
          ))}
        </div>
        <div className="dsh-judge-log-actions">
          <Button variant="outline" size="sm" onClick={() => void copyAnalysis()} disabled={copying !== null}>
            {t('log.copyAnalysis')}
          </Button>
          <Button variant="outline" size="sm" onClick={() => void copyJson()} disabled={copying !== null}>
            {t('log.copyJson')}
          </Button>
          <Button variant="outline" size="sm" onClick={onRefresh} disabled={loading}>
            {t(loading ? 'log.refreshing' : 'log.refresh')}
          </Button>
        </div>
      </div>
      <div className="dsh-judge-log-caption">
        <span>{t('log.desc')}</span>
        <span role="status" className="dsh-judge-log-copy-status" data-result={copyResult === null ? undefined : copyResult.ok ? 'copied' : 'failed'}>
          {copyResult === null ? '' : copyResult.kind === 'analysis'
            ? t(copyResult.ok ? 'log.analysisCopied' : 'log.analysisCopyFailed')
            : t(copyResult.ok ? 'log.jsonCopied' : 'log.jsonCopyFailed')}
        </span>
      </div>
      {recovered && (
        <p className="dsh-judge-log-warning" role="status">{t('log.recovered')}</p>
      )}
      {failed && !loading && (
        <p className="dsh-judge-log-error" role="alert">
          {t(entries.length === 0 ? 'log.loadFailed' : 'log.refreshFailed')}
        </p>
      )}
      {entries.length === 0 && !loaded && !failed && (
        <p className="dsh-judge-log-message" role="status">{t('log.loading')}</p>
      )}
      {entries.length === 0 && loaded && !failed && !loading && (
        <p className="dsh-judge-log-message" role="status">{t('log.empty')}</p>
      )}
      {entries.length > 0 && visible.length === 0 && (
        <p className="dsh-judge-log-message" role="status">{t('log.filterEmpty')}</p>
      )}
      {visible.length > 0 && (
        <div className="dsh-judge-log-list" role="table" aria-label={t('log.listLabel')} aria-busy={loading}>
          <div className="dsh-judge-log-head" role="row">
            {COLUMNS.map(column => <span key={column} role="columnheader">{t(`log.column.${column}`)}</span>)}
          </div>
          {visible.map(({ entry, key, result }) => {
            const date = new Date(entry.at);
            const hasTime = entry.at > 0 && Number.isFinite(date.getTime());
            const timeLabel = hasTime ? timestamp.format(date) : t('log.timeMissing');
            const resultLabel = t(`log.result.${result}`);
            const timingPhase = entry.phaseTimingsMs?.judge !== undefined ? 'judge' : entry.stage;
            const phaseMs = timingPhase === undefined ? undefined : entry.phaseTimingsMs?.[timingPhase];
            return (
              <div className="dsh-judge-log-entry" role="row" data-result={result} key={key}>
                <LogCell label={t('log.column.result')}>
                  <Tag className="dsh-judge-log-result" tone={RESULT_TONES[result]}>{resultLabel}</Tag>
                </LogCell>
                <LogCell label={t('log.column.reason')} className="dsh-judge-log-reason">
                  <strong>{reason(entry, t)}</strong>
                  {entry.stage !== undefined && <span className="dsh-judge-log-secondary">{t(`log.phase.${entry.stage}`)}</span>}
                </LogCell>
                <LogCell label={t('log.column.model')} className="dsh-judge-log-model">
                  <strong>{entry.model.trim() || t('log.modelMissing')}</strong>
                </LogCell>
                <LogCell label={t('log.column.provider')}>
                  {entry.provider.trim() || t('log.detailMissing')}
                </LogCell>
                <LogCell label={t('log.column.effort')}>
                  {entry.effort.trim() || t('log.detailMissing')}
                </LogCell>
                <LogCell label={t('log.column.time')}>
                  {hasTime ? <time dateTime={date.toISOString()}>{timeLabel}</time> : timeLabel}
                </LogCell>
                <LogCell label={t(entry.status === undefined ? 'log.column.duration' : 'log.totalDuration')} className="dsh-judge-log-timing">
                  <span className="dsh-judge-log-duration">{duration(entry.latencyMs, t)}</span>
                  {timingPhase !== undefined && phaseMs !== undefined && (
                    <span className="dsh-judge-log-secondary">{t(`log.phase.${timingPhase}`)} · {duration(phaseMs, t)}</span>
                  )}
                </LogCell>
                <div role="cell" className="dsh-judge-log-row-action">
                  <Button
                    className="dsh-judge-log-detail-action"
                    variant="ghost"
                    size="sm"
                    aria-haspopup="dialog"
                    onClick={event => { detailButton.current = event.currentTarget; setDetail(entry); }}
                    aria-label={t('log.detailButtonLabel')
                      .replace('{result}', resultLabel)
                      .replace('{time}', timeLabel)}
                  >
                    {t('log.detailButton')}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <Modal
        open={detail !== null}
        onClose={() => {
          setDetail(null);
          requestAnimationFrame(() => detailButton.current?.focus());
        }}
        title={t('log.detailTitle')}
        closeLabel={t('log.detailClose')}
        className="dsh-judge-log-dialog"
        contentClassName="dsh-judge-log-dialog-content"
      >
        {detail !== null && <LogDetails entry={detail} t={t} />}
      </Modal>
    </div>
  );
}

export const LOG_PANEL_CSS = `
.dsh-judge-log-panel { min-width: 0; container-type: inline-size; }
.dsh-judge-log-toolbar, .dsh-judge-log-filters, .dsh-judge-log-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}
.dsh-judge-log-toolbar { justify-content: space-between; gap: 8px 12px; }
.dsh-judge-log-actions { gap: 6px; }
.dsh-judge-log-filter[aria-pressed="true"] { color: var(--dsw-alias-label-primary); }
.dsh-judge-log-caption, .dsh-judge-log-message, .dsh-judge-log-error, .dsh-judge-log-warning {
  margin: 10px 0 0;
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xs-13);
}
.dsh-judge-log-error { color: var(--dsw-alias-state-error-primary); }
.dsh-judge-log-warning { color: var(--dsw-alias-state-warn-primary); }
.dsh-judge-log-caption { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; }
.dsh-judge-log-copy-status[data-result='copied'] { color: var(--dsw-alias-state-success-primary); }
.dsh-judge-log-copy-status[data-result='failed'] { color: var(--dsw-alias-state-error-primary); }
.dsh-judge-log-message { padding: 16px 0; text-align: center; }
.dsh-judge-log-list {
  --judge-log-columns: minmax(6rem, .75fr) minmax(6rem, 1.1fr) minmax(8rem, 1.5fr) minmax(6rem, 1.1fr) minmax(4rem, .55fr) minmax(9rem, 1.05fr) minmax(5rem, .7fr) 4rem;
  margin: 12px 0 0;
  min-width: 0;
}
.dsh-judge-log-head, .dsh-judge-log-entry {
  display: grid;
  grid-template-columns: var(--judge-log-columns);
  align-items: center;
  gap: 12px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l1);
}
.dsh-judge-log-head {
  padding: 9px 0;
  color: var(--dsw-alias-label-secondary);
  font: var(--dsw-font-xxs-12);
}
.dsh-judge-log-entry { padding: 10px 0; font: var(--dsw-font-xs-13); }
.dsh-judge-log-cell {
  display: grid;
  justify-items: start;
  gap: 2px;
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--dsw-alias-label-secondary);
}
.dsh-judge-log-cell strong { color: var(--dsw-alias-label-primary); font-weight: 600; }
.dsh-judge-log-cell .dsh-judge-log-result { box-sizing: border-box; max-width: 100%; white-space: normal; }
.dsh-judge-log-cell-label { display: none; }
.dsh-judge-log-secondary { font: var(--dsw-font-xxs-12); }
.dsh-judge-log-cell time, .dsh-judge-log-timing, .dsh-judge-log-phases dd { font-variant-numeric: tabular-nums; }
.dsh-judge-log-head [role='columnheader']:last-child, .dsh-judge-log-row-action { justify-self: end; }
@container (max-width: 54rem) {
  .dsh-judge-log-head { position: absolute; inline-size: 1px; block-size: 1px; padding: 0; margin: -1px; border: 0; overflow: hidden; clip-path: inset(50%); }
  .dsh-judge-log-list { border-top: 0.5px solid var(--dsw-alias-border-l1); }
  .dsh-judge-log-entry { grid-template-columns: repeat(4, minmax(0, 1fr)); align-items: start; }
  .dsh-judge-log-cell-label { display: block; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
  .dsh-judge-log-row-action { align-self: end; }
}
@container (max-width: 34rem) {
  .dsh-judge-log-entry { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .dsh-judge-log-model { grid-column: 1 / -1; }
}
.dsh-judge-log-dialog { width: min(540px, 100%); max-height: 100%; }
.dsh-judge-log-dialog-content, .dsh-judge-log-dialog-content > :last-child { min-height: 0; }
.dsh-judge-log-detail-body {
  overflow: auto;
  overflow-wrap: anywhere;
  overscroll-behavior: contain;
  color: var(--dsw-alias-label-primary);
  font: var(--dsw-font-xs-13);
}
.dsh-judge-log-detail-body:focus-visible { outline: 1px solid var(--dsw-alias-brand-primary); outline-offset: -1px; }
.dsh-judge-log-facts, .dsh-judge-log-phases { margin: 0; }
.dsh-judge-log-facts > div { display: grid; gap: 4px; padding: 10px 0; }
.dsh-judge-log-facts > div + div { border-top: 0.5px solid var(--dsw-alias-border-l1); }
.dsh-judge-log-facts dt { color: var(--dsw-alias-label-secondary); }
.dsh-judge-log-facts dd { min-width: 0; margin: 0; }
.dsh-judge-log-saved-text { margin: 4px 0 0; white-space: pre-wrap; }
.dsh-judge-log-phases > div { display: flex; justify-content: space-between; gap: 8px; }
.dsh-judge-log-phases dd { text-align: end; }
`;
