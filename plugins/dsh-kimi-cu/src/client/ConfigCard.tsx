import { useEffect, useId, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';

import { isMcpConnecting, type DoctorCheck, type DoctorReport, type InstallPlan } from '../shared/status.ts';
import type { UpdateCheck, UpdateFailureKind, UpdateStage } from '../shared/update.ts';
import { NS } from './locales.ts';
import { fetchStatus, type StatusResult } from './status-remote.ts';
import { fetchUpdateCheck, fetchUpdateOperation, startUpdate as runUpdate, type UpdateCheckResult } from './update-remote.ts';

type ConfigCardProps = PropsLocale<typeof NS>;

type CardState = { kind: 'loading' } | StatusResult;

type UpdateState =
  | { kind: 'checking' }
  | { kind: 'ready'; check: UpdateCheck }
  | { kind: 'unavailable'; message: string };

type RunState =
  | { kind: 'idle' }
  | { kind: 'checking' | 'submitting' | 'unavailable' }
  | { kind: 'running'; stage: UpdateStage }
  | { kind: 'done'; upToDate: boolean; version: string | null; reconnect: 'done' | 'failed' | 'skipped' }
  | { kind: 'failed'; failure: UpdateFailureKind; raw: string };

const STATUS_POLL_INTERVAL = 2_000;
const STATUS_RETRY_DELAYS = [2_000, 4_000, 8_000, 16_000];

const NOTE_KEYS = {
  'detection-failed': 'note.detection-failed',
  'override-missing': 'note.override-missing',
  'localappdata-missing': 'note.localappdata-missing',
  'legacy-install': 'note.legacy-install',
  'mcp-command-missing': 'note.mcp-command-missing',
} as const;

function mcpHintKey(state: string | undefined): string | null {
  switch (state) {
    case 'connected': return null;
    case 'connecting': return 'status.mcpConnecting';
    case 'reconnecting': return 'status.mcpReconnecting';
    case 'conflict': return 'status.mcpConflict';
    case 'failed':
    case 'registration-failed': return 'status.mcpFailed';
    default: return 'status.mcpDisconnected';
  }
}

const CHECK_KEYS: Record<string, string> = {
  accessibility: 'check.accessibility',
  'screen-recording': 'check.screen-recording',
  'runtime-control': 'check.runtime-control',
  skylight: 'check.skylight',
  'bg-input': 'check.bg-input',
  'signed-keyboard': 'check.signed-keyboard',
  mcp: 'check.mcp',
};

function checkLabel(tr: (key: string) => string, check: DoctorCheck): string {
  const key = CHECK_KEYS[check.id];
  return key === undefined ? check.label : tr(key);
}

const CHECK_MARKS = { passed: '✅', failed: '❌', unknown: '❔' } as const;

function CheckResults({ checks, tr }: { checks: DoctorCheck[]; tr: (key: string) => string }): ReactElement {
  return (
    <ul className="dsh-kimi-cu-check-list">
      {checks.map((check) => {
        const outcome = check.ok === true ? 'passed' : check.ok === false ? 'failed' : 'unknown';
        const result = tr('check.' + outcome);
        return (
          <li key={check.id} className={outcome === 'failed' ? 'dsh-kimi-cu-error' : undefined}>
            <span role="img" aria-label={result} title={result}>{CHECK_MARKS[outcome]}</span>
            <div>
              <span className="dsh-kimi-cu-check-name">{checkLabel(tr, check)}</span>
              {check.id === 'runtime-control' && check.ok === false ? (
                <div className="dsh-kimi-cu-hint dsh-kimi-cu-detail">{check.label}</div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function getDoctorOutcome(doctor: DoctorReport): DoctorReport['outcome'] {
  if (doctor.outcome !== undefined) return doctor.outcome;
  if (!doctor.ran) return 'not-run';
  if (doctor.ok) return 'passed';
  return doctor.checks.some((check) => check.ok === false) ? 'failed' : 'unknown';
}

function toUpdateState(result: UpdateCheckResult): UpdateState {
  return result.kind === 'ok'
    ? { kind: 'ready', check: result.check }
    : { kind: 'unavailable', message: result.message };
}

function docsUrl(install: InstallPlan): string {
  const language = typeof navigator === 'undefined' ? 'en' : navigator.language.toLowerCase();
  return language.startsWith('zh') ? install.docsUrl : install.docsUrlEn;
}

export function ConfigCard(props: ConfigCardProps): ReactElement {
  const { t } = props;
  const tr = t as unknown as (key: string) => string;
  const checksHeading = useId();
  const [state, setState] = useState<CardState>({ kind: 'loading' });
  const [showAllChecks, setShowAllChecks] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const [update, setUpdate] = useState<UpdateState>({ kind: 'checking' });
  const [run, setRun] = useState<RunState>({ kind: 'checking' });
  const [query, setQuery] = useState(0);
  const streaming = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let failures = 0;
    const poll = async (): Promise<void> => {
      const operation = await fetchUpdateOperation(controller.signal);
      if (controller.signal.aborted) return;
      if (operation === null) {
        setRun({ kind: 'unavailable' });
        const delay = STATUS_RETRY_DELAYS[failures++];
        if (delay !== undefined) timer = setTimeout(() => { void poll(); }, delay);
        return;
      }
      failures = 0;
      if (operation.state === 'running') {
        setRun({ kind: 'running', stage: operation.stage });
        timer = setTimeout(() => { void poll(); }, STATUS_POLL_INTERVAL);
      } else if (operation.state === 'idle') {
        setRun({ kind: 'idle' });
      } else if (operation.event.type === 'done') {
        const event = operation.event;
        setRun({ kind: 'done', upToDate: event.upToDate, version: event.version, reconnect: event.reconnect });
        void fetchStatus(false).then((result) => { if (!controller.signal.aborted) setState(result); });
        loadUpdate();
      } else {
        setRun({ kind: 'failed', failure: operation.event.kind, raw: operation.event.raw });
        void fetchStatus(false).then((result) => { if (!controller.signal.aborted) setState(result); });
      }
    };
    void poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [query]);

  const retryOperation = (): void => {
    setRun({ kind: 'checking' });
    setQuery((previous) => previous + 1);
  };

  const loadUpdate = (): void => {
    setUpdate({ kind: 'checking' });
    void fetchUpdateCheck().then((result) => setUpdate(toUpdateState(result)));
  };

  useEffect(() => {
    let alive = true;
    void fetchStatus(false).then((result) => {
      if (alive) setState(result);
    });
    void fetchUpdateCheck().then((result) => {
      if (!alive) return;
      setUpdate(toUpdateState(result));
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const mcpState = state.kind === 'ok' ? state.status.mcpStatus?.state : undefined;
    if (!isMcpConnecting(mcpState)) return;
    let alive = true;
    const timer = setTimeout(() => {
      void fetchStatus(false).then((result) => {
        if (alive) setState(result);
      });
    }, 1_000);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [state]);

  const recheck = (): void => {
    if (streaming.current) return;
    setState({ kind: 'loading' });
    setCopied(false);
    setCopyFailed(false);
    retryOperation();
    setUpdate({ kind: 'checking' });
    void fetchStatus(true).then((result) => {
      if (result.kind === 'ok') setShowAllChecks(true);
      setState(result);
      loadUpdate();
    });
  };

  const copy = (command: string): void => {
    setCopyFailed(false);
    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard === undefined) {
      setCopyFailed(true);
      return;
    }
    void clipboard.writeText(command).then(
      () => setCopied(true),
      () => setCopyFailed(true),
    );
  };

  const updateNow = (): void => {
    if (streaming.current || (run.kind !== 'idle' && run.kind !== 'failed')) return;
    streaming.current = true;
    setRun({ kind: 'submitting' });
    void runUpdate((event) => {
      if (event.type === 'stage') {
        setRun({ kind: 'running', stage: event.stage });
        return;
      }
      if (event.type === 'error') {
        if (event.kind === 'timeout' || event.kind === 'busy') retryOperation();
        else setRun({ kind: 'failed', failure: event.kind, raw: event.raw });
        return;
      }
      setRun({ kind: 'done', upToDate: event.upToDate, version: event.version, reconnect: event.reconnect });
      void fetchStatus(false).then((result) => setState(result));
      loadUpdate();
    }).then((outcome) => {
      streaming.current = false;
      if (outcome.kind === 'rejected') {
        setRun({ kind: 'failed', failure: 'unknown', raw: outcome.message });
      } else if (outcome.kind === 'interrupted') {
        retryOperation();
      }
    });
  };

  if (state.kind === 'loading') {
    return (
      <div className="dsh-kimi-cu-card">
        <div className="dsh-kimi-cu-hint">{t('status.loading')}</div>
      </div>
    );
  }

  if (state.kind === 'error') {
    return (
      <div className="dsh-kimi-cu-card">
        <div className="dsh-kimi-cu-row">
          <div className="dsh-kimi-cu-label">{t('status.state')}</div>
          <div className="dsh-kimi-cu-value">
            <div className="dsh-kimi-cu-hint dsh-kimi-cu-error">{t('status.error')}</div>
          </div>
          <div className="dsh-kimi-cu-control">
            <Button variant="outline" size="sm" onClick={recheck}>{t('status.retry')}</Button>
          </div>
        </div>
      </div>
    );
  }

  const status = state.status;

  if (!status.supported) {
    return (
      <div className="dsh-kimi-cu-card">
        <div className="dsh-kimi-cu-hint">{t('status.unsupported')}</div>
      </div>
    );
  }

  const install = status.install;
  const docs = install === null ? null : docsUrl(install);
  const detectionFailed = status.notes.includes('detection-failed');
  const overrideMissing = status.notes.includes('override-missing');
  const localAppDataMissing = status.notes.includes('localappdata-missing');
  const pathIssue = overrideMissing || localAppDataMissing;
  const legacy = status.notes.includes('legacy-install');
  const commandMissing = status.notes.includes('mcp-command-missing');
  const installUnknown = detectionFailed || (!status.installed && pathIssue);
  const launcherUnknown = detectionFailed || (localAppDataMissing && !overrideMissing);
  const launcher = status.doctor.outcome === undefined && (!status.installed || pathIssue || commandMissing) ? null : status.mcp;
  const doctorOutcome = getDoctorOutcome(status.doctor);
  const diagnosticChecks = status.doctor.diagnosticChecks ?? [];
  const launcherPath = launcher !== null && launcher.command !== status.path ? launcher.command : null;
  const doctorUnconfirmed = status.installed && (doctorOutcome === 'unknown' || doctorOutcome === 'not-run');
  const localCheckFailed = status.installed && (doctorOutcome === 'failed' || (launcher === null && !launcherUnknown));
  const mcpHint = mcpHintKey(status.mcpStatus?.state);
  const canConnect = status.installed && !detectionFailed && !pathIssue && launcher !== null && doctorOutcome === 'passed';
  const connectionHint = status.mcpStatus == null && !canConnect ? 'status.mcpNotConnected' : mcpHint;
  const connectionText = tr(connectionHint ?? 'status.mcpConnected');
  const connectionError = mcpHint === null ? undefined : status.mcpStatus?.lastError;
  const showInstall = !detectionFailed && !pathIssue && (!status.installed || legacy || commandMissing);
  const checks = showAllChecks ? status.doctor.checks : status.doctor.checks.filter((check) => check.ok !== true);
  const showDoctor = showAllChecks || (status.installed && doctorOutcome !== 'passed') || Boolean(status.doctor.error);
  const failedPermission = (id: string): boolean => status.platform === 'darwin'
    && status.doctor.checks.some((check) => check.id === id && check.ok === false);
  const accessibilityFailed = failedPermission('accessibility');
  const screenRecordingFailed = failedPermission('screen-recording');
  const permissionHint = accessibilityFailed && screenRecordingFailed ? t('fix.macos')
    : accessibilityFailed ? t('fix.accessibility')
    : screenRecordingFailed ? t('fix.screenRecording') : null;
  const badge = ((): string => {
    if (detectionFailed) return t('status.detectionFailed');
    if (pathIssue) return t('status.pathIssue');
    if (!status.installed) return t('status.missing.title');
    if (localCheckFailed) return t('status.notReady.title');
    if (doctorUnconfirmed) return t('status.localUnknown');
    if (mcpHint !== null) return t('status.mcpNotReady');
    return t('status.ready.title');
  })();
  const ready = canConnect && mcpHint === null;

  const updateHint = ((): string => {
    if (run.kind === 'running') return tr('update.stage.' + run.stage);
    if (run.kind === 'failed') return tr('update.failed.' + run.failure);
    if (run.kind === 'unavailable') return t('update.statusUnavailable');
    if (run.kind === 'checking') return t('update.statusChecking');
    if (run.kind === 'submitting') return t('update.submitting');
    if (run.kind === 'done') {
      if (run.upToDate || run.version === null) return t('update.hint.latest');
      return t('update.done') + ' ' + run.version;
    }
    if (update.kind === 'checking') return t('update.hint.checking');
    if (update.kind === 'unavailable') return t('update.hint.unavailable');
    return update.check.hasUpdate ? t('update.hint.available') : t('update.hint.latest');
  })();

  const updateLabel = ((): string => {
    if (run.kind === 'running') return t('update.running');
    if (run.kind === 'failed') return t('status.retry');
    if (run.kind === 'unavailable') return t('update.retryStatus');
    if (run.kind === 'checking') return t('update.check');
    if (run.kind === 'submitting') return t('update.action');
    if (run.kind === 'done') return t('update.latest');
    if (update.kind === 'ready') {
      return update.check.hasUpdate
        ? t('update.to') + ' ' + (update.check.latest ?? '')
        : t('update.latest');
    }
    if (update.kind === 'unavailable') return t('update.action');
    return t('update.check');
  })();

  const updateDisabled = run.kind !== 'unavailable' && (
    (run.kind !== 'idle' && run.kind !== 'failed')
    || update.kind === 'checking'
    || (update.kind === 'ready' && !update.check.hasUpdate)
  );
  const updateAction = run.kind === 'unavailable' ? retryOperation : updateNow;

  return (
    <div className="dsh-kimi-cu-card">
      <div className="dsh-kimi-cu-row">
        <div className="dsh-kimi-cu-label">{t('status.state')}</div>
        <div className="dsh-kimi-cu-value">
          <Tag tone={ready ? 'info' : 'danger'}>{badge}</Tag>
          {!status.installed && !installUnknown ? <div className="dsh-kimi-cu-hint">{t('status.missing.hint')}</div> : null}
          {ready && !showAllChecks && !legacy ? (
            <div className="dsh-kimi-cu-hint">{t('status.ready.hint')}</div>
          ) : null}
          {!showAllChecks && connectionHint !== null && (canConnect || status.mcpStatus != null) ? (
            <div className="dsh-kimi-cu-hint dsh-kimi-cu-detail">{connectionText}{connectionError ? ' · ' + connectionError : ''}</div>
          ) : null}
          {Object.entries(NOTE_KEYS).map(([note, key]) => status.notes.includes(note) && !(pathIssue && note === 'mcp-command-missing')
            ? <div key={note} className="dsh-kimi-cu-hint">{t(key)}</div>
            : null)}
        </div>
        <div className="dsh-kimi-cu-control">
          <Button variant="ghost" size="sm" disabled={run.kind === 'running' || run.kind === 'submitting'} onClick={recheck}>
            {t('status.recheck')}
          </Button>
        </div>
      </div>

      {showDoctor ? (
        <section className="dsh-kimi-cu-check-panel" aria-labelledby={checksHeading}>
          <header className="dsh-kimi-cu-check-header">
            <h3 id={checksHeading}>{t('status.checks')}</h3>
            <dl className="dsh-kimi-cu-verdict">
              <div>
                <dt>{t('doctor.summary')}</dt>
                <dd className={doctorOutcome === 'failed' ? 'dsh-kimi-cu-error' : undefined}>
                  {doctorOutcome !== 'not-run' ? <span aria-hidden="true">{CHECK_MARKS[doctorOutcome]}</span> : null}
                  <span>{tr('check.' + doctorOutcome)}</span>
                </dd>
              </div>
            </dl>
          </header>
          {showAllChecks ? (
            <dl className="dsh-kimi-cu-check-overview">
              <div>
                <dt>{t('status.installation')}</dt>
                <dd>{installUnknown ? t('check.unknown') : status.installed ? t('check.installed') : t('check.missing')}</dd>
              </div>
              <div>
                <dt>{t('status.launcher')}</dt>
                <dd>{launcher !== null ? t('check.found') : launcherUnknown ? t('check.unknown') : t('check.missing')}</dd>
              </div>
              <div>
                <dt>{t('status.connection')}</dt>
                <dd className="dsh-kimi-cu-detail">
                  {connectionText}{connectionError ? <span className="dsh-kimi-cu-connection-error"> · {connectionError}</span> : null}
                </dd>
              </div>
            </dl>
          ) : null}
          {checks.length > 0 ? (
            <section className="dsh-kimi-cu-service-checks" aria-label={t('doctor.service')}>
              {showAllChecks && diagnosticChecks.length > 0 ? <h4>{t('doctor.service')}</h4> : null}
              <CheckResults checks={checks} tr={tr} />
            </section>
          ) : null}
          {status.doctor.error ? (
            <div className="dsh-kimi-cu-hint dsh-kimi-cu-error dsh-kimi-cu-detail">{status.doctor.error}</div>
          ) : null}
          {permissionHint !== null ? <div className="dsh-kimi-cu-hint">{permissionHint}</div> : null}
          {showAllChecks && (launcherPath !== null || diagnosticChecks.length > 0) ? (
            <details className="dsh-kimi-cu-check-group">
              <summary>{t('status.troubleshooting')}</summary>
              <div className="dsh-kimi-cu-troubleshooting">
                {launcherPath !== null ? (
                  <div>
                    <h4>{t('status.launcherPath')}</h4>
                    <code className="dsh-kimi-cu-detail">{launcherPath}</code>
                  </div>
                ) : null}
                {diagnosticChecks.length > 0 ? (
                  <section aria-label={t('doctor.diagnostic')}>
                    <h4>{t('doctor.diagnostic')}</h4>
                    <CheckResults checks={diagnosticChecks} tr={tr} />
                  </section>
                ) : null}
              </div>
            </details>
          ) : null}
        </section>
      ) : null}

      {status.installed ? (
        <>
          <div className="dsh-kimi-cu-row">
            <div className="dsh-kimi-cu-label">{t('status.version')}</div>
            <div className="dsh-kimi-cu-value">{status.version ?? '—'}</div>
          </div>
          {status.path === null ? null : (
            <div className="dsh-kimi-cu-row">
              <div className="dsh-kimi-cu-label">{t('status.path')}</div>
              <div className="dsh-kimi-cu-value dsh-kimi-cu-path">{status.path}</div>
            </div>
          )}
          <div className="dsh-kimi-cu-row">
            <div className="dsh-kimi-cu-label">{t('update.label')}</div>
            <div className="dsh-kimi-cu-value">
              <div className={run.kind === 'failed' ? 'dsh-kimi-cu-hint dsh-kimi-cu-error' : 'dsh-kimi-cu-hint'}>
                {updateHint}
              </div>
              {run.kind === 'done' && run.reconnect === 'failed' ? (
                <div className="dsh-kimi-cu-hint">{t('update.reconnectFailed')}</div>
              ) : null}
            </div>
            <div className="dsh-kimi-cu-control">
              <Button variant="outline" size="sm" disabled={updateDisabled} onClick={updateAction}>
                {updateLabel}
              </Button>
            </div>
          </div>
          {run.kind === 'failed' ? (
            <div className="dsh-kimi-cu-row">
              <div className="dsh-kimi-cu-label" />
              <div className="dsh-kimi-cu-span">
                <details className="dsh-kimi-cu-raw">
                  <summary>{t('update.raw')}</summary>
                  <pre className="dsh-kimi-cu-command"><code>{run.raw}</code></pre>
                </details>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {showInstall && install !== null ? (
        <div className="dsh-kimi-cu-row">
          <div className="dsh-kimi-cu-label">{t('status.install')}</div>
          <div className="dsh-kimi-cu-span">
            <pre className="dsh-kimi-cu-command"><code>{install.command}</code></pre>
            <div className="dsh-kimi-cu-actions">
              <Button variant="outline" size="sm" onClick={() => copy(install.command)}>
                {copied ? t('status.copied') : t('status.copy')}
              </Button>
              {docs === null ? null : (
                <a className="dsh-kimi-cu-link" href={docs} target="_blank" rel="noreferrer">
                  {t('status.docs')}
                </a>
              )}
            </div>
            {copyFailed ? <div className="dsh-kimi-cu-hint">{t('status.copyFailed')}</div> : null}
            <ol className="dsh-kimi-cu-steps">
              {install.steps.filter((step) => !status.installed || step !== 'grant-permissions')
                .map((step) => <li key={step}>{tr('step.' + step)}</li>)}
            </ol>
          </div>
        </div>
      ) : (
        <div className="dsh-kimi-cu-row">
          <div className="dsh-kimi-cu-label">{t('status.docs.label')}</div>
          <div className="dsh-kimi-cu-span">
            {docs === null ? null : (
              <a className="dsh-kimi-cu-link" href={docs} target="_blank" rel="noreferrer">
                {t('status.docs')}
              </a>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
