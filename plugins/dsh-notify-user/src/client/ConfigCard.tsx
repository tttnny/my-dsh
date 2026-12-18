import { ConfigPage, ConfigGroup } from '../../../../tools/ui/config-page.js';
import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, ReactElement } from 'react';
import { Button, Input, Menu, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type {} from '@deepseek-ai/dsh-client-ui-session/client';
import {
  DEFAULT_NUDGE_AFTER,
  MAX_NUDGE_AFTER,
  NUDGE_THRESHOLD_FIELDS,
  SUMMARY_RENDERS,
  enqueueConfigWrite,
  readConfig,
  type ClientConfig,
  type ConfigForm,
  type ConfigSnapshot,
  type NudgeMode,
  type SummaryRender,
} from './config.js';
import { NS, type NotifyKey } from './locales.js';
import { NotifyCardView } from './NotifyCard.js';

type ConfigCardProps = PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof NS> & { form: ConfigForm };

const REPORT_MODES = ['structured', 'summary'] as const;

const BODY_MODES = ['always', 'collapsed', 'expanded'] as const;

type BodyMode = typeof BODY_MODES[number];

interface ThresholdDraft {
  readonly text: string;
  readonly status: 'editing' | 'pending' | 'rejected';
}

interface Choice<T extends string> {
  readonly id: T;
  readonly label: string;
}

const REPORT_MODE_LABELS = {
  structured: 'config.reportMode.structured',
  summary: 'config.reportMode.summary',
} as const satisfies Record<typeof REPORT_MODES[number], NotifyKey>;

const SUMMARY_RENDER_LABELS = {
  card: 'config.summaryRender.card',
  prose: 'config.summaryRender.prose',
} as const satisfies Record<SummaryRender, NotifyKey>;

const BODY_MODE_LABELS = {
  always: 'config.bodyMode.always',
  collapsed: 'config.bodyMode.collapsed',
  expanded: 'config.bodyMode.expanded',
} as const satisfies Record<BodyMode, NotifyKey>;

const PREVIEW_TIME = new Date(2025, 9, 28, 18, 47).getTime();

function bodyModeOf(config: ClientConfig): BodyMode {
  if (!config.collapsible) return 'always';
  return config.bodyExpandedByDefault ? 'expanded' : 'collapsed';
}

function parseThreshold(text: string): number | undefined {
  const value = Number(text);
  return Number.isInteger(value) && value >= 1 && value <= MAX_NUDGE_AFTER ? value : undefined;
}

function writeThreshold(form: ConfigForm, mode: NudgeMode, next: number, editing: boolean): Promise<boolean | undefined> {
  return enqueueConfigWrite(form, async () => {
    const snapshot = form.getSnapshot();
    if (snapshot.status !== 'ready' || !snapshot.writable) return undefined;
    const current = readConfig(snapshot)?.nudgeAfter[mode];
    if (editing && current === 0) return undefined;
    return current === next || await form.mutate([
      { op: 'set', path: [NUDGE_THRESHOLD_FIELDS[mode]], value: next },
    ], snapshot.revision);
  });
}

function SettingRow({ label, hint, children }: {
  label: string;
  hint?: string;
  children: ReactElement;
}): ReactElement {
  return (
    <div className="dsh-notify-config-row">
      <div className="dsh-notify-config-info">
        <div>{label}</div>
        {hint && <div className="dsh-notify-config-hint">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function ChoiceSelect<T extends string>({ label, options, value, disabled, onSelect }: {
  readonly label: string;
  readonly options: readonly Choice<T>[];
  readonly disabled: boolean;
  readonly value: T;
  readonly onSelect: (id: T) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const current = options.find(option => option.id === value)?.label ?? value;
  useEffect(() => { if (disabled) setOpen(false); }, [disabled]);
  return (
    <Menu
      className="my-dsh-choice"
      open={open && !disabled}
      anchor={(
        <Button variant="outline" className="my-dsh-menu" disabled={disabled}
          aria-label={`${label} · ${current}`} aria-haspopup="menu" aria-expanded={open && !disabled}
          onClick={() => setOpen(!open)}>
          <span>{current}</span>
        </Button>
      )}
      items={options}
      selectedId={value}
      onSelect={id => {
        setOpen(false);
        const option = options.find(item => item.id === id);
        if (!disabled && option && option.id !== value) onSelect(option.id);
      }}
      onClose={() => setOpen(false)}
      autoFocus
      portal
      minWidthFromAnchor
    />
  );
}

function ThresholdRow({ form, t, mode, value, writable }: ConfigCardProps & {
  mode: NudgeMode;
  value: number;
  writable: boolean;
}): ReactElement {
  const label = t(mode === 'ptc' ? 'config.threshold.ptc' : 'config.threshold.native');
  const errorId = useId();
  const [draft, setDraft] = useState<ThresholdDraft>();
  const [toggleFailed, setToggleFailed] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const draftRef = useRef<ThresholdDraft | undefined>(undefined);

  const updateDraft = (next?: ThresholdDraft): void => {
    draftRef.current = next;
    setDraft(next);
  };

  useEffect(() => {
    if (value > 0 && writable) return;
    setInvalid(false);
    draftRef.current = undefined;
    setDraft(undefined);
  }, [value, writable]);

  useEffect(() => () => {
    const draft = draftRef.current;
    if (draft?.status !== 'editing') return;
    const next = parseThreshold(draft.text);
    if (next !== undefined) void writeThreshold(form, mode, next, true).catch(() => false);
  }, [form, mode]);

  const commitThreshold = (): void => {
    const current = draftRef.current;
    if (current === undefined || current.status === 'pending') return;
    const next = parseThreshold(current.text);
    if (next === undefined || value === 0 || !writable) {
      setInvalid(next === undefined && value > 0 && writable);
      updateDraft();
      return;
    }
    const pending: ThresholdDraft = { ...current, status: 'pending' };
    updateDraft(pending);
    void writeThreshold(form, mode, next, true).catch(() => false).then((accepted) => {
      if (draftRef.current !== pending) return;
      updateDraft(accepted === false ? { ...pending, status: 'rejected' } : undefined);
    });
  };

  const resetThreshold = (): void => {
    if (!writable) return;
    setInvalid(false);
    setToggleFailed(false);
    updateDraft();
    void writeThreshold(form, mode, DEFAULT_NUDGE_AFTER[mode], false)
      .catch(() => false).then((accepted) => { setToggleFailed(accepted === false); });
  };

  const error = invalid
    ? t('config.threshold.invalid')
    : toggleFailed || draft?.status === 'rejected'
      ? t('config.write.failed')
      : null;

  return (
    <>
      <SettingRow label={label} hint={t(mode === 'ptc' ? 'config.threshold.ptcHint' : 'config.threshold.nativeHint')}>
        <div className="dsh-notify-config-field">
          {value === 0 ? null : (
            <>
              <Input
                className="dsh-notify-config-input"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_NUDGE_AFTER}
                step={1}
                value={draft?.text ?? String(value)}
                aria-label={label}
                aria-invalid={invalid ? true : undefined}
                aria-describedby={error === null ? undefined : errorId}
                onChange={(event: ChangeEvent<HTMLInputElement>) => {
                  setInvalid(false);
                  updateDraft({ text: event.target.value, status: 'editing' });
                }}
                onBlur={commitThreshold}
                onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
              />
              <span className="dsh-notify-config-unit">{t('config.threshold.unit')}</span>
              <Button
                variant="ghost"
                size="sm"
                disabled={!writable || value === DEFAULT_NUDGE_AFTER[mode]}
                aria-label={t('config.threshold.resetLabel', { label, value: DEFAULT_NUDGE_AFTER[mode] })}
                onClick={resetThreshold}
              >
                {t('config.threshold.reset', { value: DEFAULT_NUDGE_AFTER[mode] })}
              </Button>
            </>
          )}
          <Switch
            checked={value > 0}
            disabled={!writable}
            label={t(mode === 'ptc' ? 'config.nudgeEnabled.ptc' : 'config.nudgeEnabled.native')}
            onChange={(next: boolean) => {
              void writeThreshold(form, mode, next ? DEFAULT_NUDGE_AFTER[mode] : 0, false)
                .catch(() => false).then(accepted => { setToggleFailed(accepted === false); });
            }}
          />
        </div>
      </SettingRow>
      {error === null ? null : (
        <div id={errorId} className="dsh-notify-config-error" role="alert">{error}</div>
      )}
    </>
  );
}

export function ConfigCard(props: ConfigCardProps): ReactElement {
  const { form, t, useSessions } = props;
  const [snapshot, setSnapshot] = useState<ConfigSnapshot>(() => form.getSnapshot());
  const [config, setConfig] = useState(() => readConfig(snapshot));
  const [error, setError] = useState<string | null>(null);
  const [bodyModeDraft, setBodyModeDraft] = useState<{ mode: BodyMode }>();
  const sessionById = useSessions(state => state.byId);

  const enqueue = async (operation: () => Promise<boolean>): Promise<void> => {
    const accepted = await enqueueConfigWrite(form, () => {
      const latest = form.getSnapshot();
      return latest.status === 'ready' && latest.writable ? operation() : Promise.resolve(undefined);
    }).catch(() => false);
    if (accepted !== true) setConfig(readConfig(form.getSnapshot()));
    setError(accepted === false ? t('config.write.failed') : null);
  };

  useEffect(() => {
    const sync = (): void => {
      const next = form.getSnapshot();
      setSnapshot(next);
      setConfig(readConfig(next));
    };
    sync();
    return form.subscribe(sync);
  }, [form]);

  if (config === undefined) {
    const note = snapshot.status === 'loading'
      ? t('toggle.loading')
      : snapshot.status === 'error'
        ? t('config.error', { message: snapshot.error ?? t('toggle.stateError') })
        : t('config.unavailable');
    return (
      <div className="dsh-notify-config">
        <div className="dsh-notify-config-note" role={snapshot.status === 'error' ? 'alert' : undefined}>{note}</div>
      </div>
    );
  }

  const bodyMode = bodyModeDraft?.mode ?? bodyModeOf(config);
  const drawsCard = !(config.summaryOnly && config.summaryRender === 'prose');
  const write = (field: string, value: unknown): void => { void enqueue(() => form.set(field, value)); };

  const chooseBodyMode = (mode: BodyMode): void => {
    const draft = { mode };
    setBodyModeDraft(draft);
    void enqueue(() => form.mutate([
      { op: 'set', path: ['collapsible'], value: mode !== 'always' },
      { op: 'set', path: ['bodyExpandedByDefault'], value: mode === 'expanded' },
    ])).then(() => {
      setBodyModeDraft((current) => current === draft ? undefined : current);
    });
  };

  const resetOverride = (sessionId: string): void => {
    setConfig((current) => {
      if (current === undefined) return current;
      const sessionOverrides = { ...current.sessionOverrides };
      delete sessionOverrides[sessionId];
      return { ...current, sessionOverrides };
    });
    void enqueue(() => form.mutate([{ op: 'unset', path: ['sessionOverrides', sessionId] }]));
  };

  const sessionLabel = (sessionId: string): string => {
    const row = sessionById?.[sessionId];
    const title = row?.displayTitle?.trim() || row?.title?.trim() || '';
    if (title.length > 0 && title !== sessionId) return title;
    return sessionId.length > 16 ? `…${sessionId.slice(-8)}` : sessionId;
  };

  const overrideIds = Object.keys(config.sessionOverrides)
    .sort((left, right) => sessionLabel(left).localeCompare(sessionLabel(right)) || left.localeCompare(right));

  const reportModeLabel = t(config.summaryOnly ? 'config.reportMode.summary' : 'config.reportMode.structured');
  const displayLabel = config.summaryOnly
    ? t(SUMMARY_RENDER_LABELS[config.summaryRender])
    : t(BODY_MODE_LABELS[bodyMode]);
  const previewData = {
    title: t('config.preview.title'),
    message: t('config.preview.body'),
    time: PREVIEW_TIME,
    settled: true,
  };

  return (
    <fieldset className="dsh-notify-config" disabled={!snapshot.writable}>
      <ConfigPage>
        {snapshot.writable ? null : <div className="dsh-notify-config-note">{t('toggle.readOnly')}</div>}
        <ConfigGroup title={t('config.reminders')}>
          <SettingRow label={t('config.defaultEnabled.label')} hint={t('config.defaultEnabled.hint')}>
            <Switch
              checked={config.defaultEnabled}
              label={t('config.defaultEnabled.label')}
              onChange={(next: boolean) => {
                setConfig({ ...config, defaultEnabled: next });
                write('defaultEnabled', next);
              }}
            />
          </SettingRow>
          <div className="dsh-notify-config-overrides">
            <div className="dsh-notify-config-subhead">{t('config.overrides.title')}</div>
            {overrideIds.length === 0 ? (
              <div className="dsh-notify-config-hint">{t('config.overrides.empty')}</div>
            ) : (
              <ul className="dsh-notify-config-override-list">
                {overrideIds.map((sessionId) => {
                  const label = sessionLabel(sessionId);
                  const enabled = config.sessionOverrides[sessionId] === true;
                  return (
                    <li key={sessionId} className="dsh-notify-config-override" data-session-id={sessionId}>
                      <span className="dsh-notify-config-override-title">{label}</span>
                      <span className="dsh-notify-config-override-value">
                        {t(enabled ? 'config.overrides.on' : 'config.overrides.off')}
                      </span>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={!snapshot.writable}
                        aria-label={t('config.overrides.resetLabel', { session: label })}
                        onClick={() => { resetOverride(sessionId); }}
                      >
                        {t('config.overrides.reset')}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <ThresholdRow {...props} mode="ptc" value={config.nudgeAfter.ptc} writable={snapshot.writable} />
          <ThresholdRow {...props} mode="native" value={config.nudgeAfter.native} writable={snapshot.writable} />
          <SettingRow label={t('config.resetOnProse.label')} hint={t('config.resetOnProse.hint')}>
            <Switch
              checked={config.resetOnProse}
              label={t('config.resetOnProse.label')}
              onChange={(next: boolean) => {
                setConfig({ ...config, resetOnProse: next });
                write('resetOnProse', next);
              }}
            />
          </SettingRow>
        </ConfigGroup>
        <ConfigGroup title={t('config.display')}>
          <SettingRow label={t('config.reportMode.label')}>
            <ChoiceSelect
              disabled={!snapshot.writable}
              label={t('config.reportMode.label')}
              value={config.summaryOnly ? 'summary' : 'structured'}
              options={REPORT_MODES.map((id) => ({ id, label: t(REPORT_MODE_LABELS[id]) }))}
              onSelect={(id) => {
                const summary = id === 'summary';
                setConfig({ ...config, summaryOnly: summary });
                write('summaryOnly', summary);
              }}
            />
          </SettingRow>
          {config.summaryOnly ? (
            <SettingRow label={t('config.summaryRender.label')}>
              <ChoiceSelect
                disabled={!snapshot.writable}
                label={t('config.summaryRender.label')}
                value={config.summaryRender}
                options={SUMMARY_RENDERS.map((id) => ({ id, label: t(SUMMARY_RENDER_LABELS[id]) }))}
                onSelect={(id) => {
                  setConfig({ ...config, summaryRender: id });
                  write('summaryRender', id);
                }}
              />
            </SettingRow>
          ) : (
            <SettingRow label={t('config.bodyMode.label')}>
              <ChoiceSelect
                disabled={!snapshot.writable}
                label={t('config.bodyMode.label')}
                value={bodyMode}
                options={BODY_MODES.map((id) => ({ id, label: t(BODY_MODE_LABELS[id]) }))}
                onSelect={(id) => { chooseBodyMode(id); }}
              />
            </SettingRow>
          )}
          {drawsCard ? (
            <SettingRow label={t('config.showTime.label')}>
              <Switch
                checked={config.showTime}
                label={t('config.showTime.label')}
                onChange={(next: boolean) => {
                  setConfig({ ...config, showTime: next });
                  write('showTime', next);
                }}
              />
            </SettingRow>
          ) : null}
          <div className="dsh-notify-config-preview" role="group" aria-label={t('config.preview.label')}>
            <div className="dsh-notify-config-preview-label">{t('config.preview.label')}</div>
            <span className="dsh-notify-sr-only" aria-live="polite">
              {t('config.preview.description', { mode: reportModeLabel, display: displayLabel })}
            </span>
            <NotifyCardView
              data={previewData}
              openFile={() => {}}
              t={t}
              presentation={{
                collapsible: bodyMode !== 'always',
                summaryOnly: config.summaryOnly,
                summaryRender: config.summaryRender,
                bodyExpandedByDefault: bodyMode === 'expanded',
                showTime: config.showTime,
              }}
            />
          </div>
        </ConfigGroup>
        {error === null ? null : <div className="dsh-notify-config-error" role="alert">{error}</div>}
      </ConfigPage>
    </fieldset>
  );
}
