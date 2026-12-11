import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, ReactElement } from 'react';
import { Input, Pill, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import {
  CARD_PLACEMENTS,
  DEFAULT_NUDGE_AFTER,
  MAX_NUDGE_AFTER,
  NUDGE_THRESHOLD_FIELDS,
  SUMMARY_RENDERS,
  enqueueConfigWrite,
  readConfig,
  type ClientConfig,
  type ConfigForm,
  type NudgeMode,
  type SummaryRender,
} from './config.js';
import { NS, type NotifyKey } from './locales.js';


type ConfigCardProps = PropsLocale<typeof NS> & { form: ConfigForm };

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
  blue: 'config.summaryRender.blue',
  prose: 'config.summaryRender.prose',
} as const satisfies Record<SummaryRender, NotifyKey>;

const BODY_MODE_LABELS = {
  always: 'config.bodyMode.always',
  collapsed: 'config.bodyMode.collapsed',
  expanded: 'config.bodyMode.expanded',
} as const satisfies Record<BodyMode, NotifyKey>;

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

function ChoiceGroup<T extends string>({ label, options, value, onSelect }: {
  readonly label: string;
  readonly options: readonly Choice<T>[];
  readonly value: T;
  readonly onSelect: (id: T) => void;
}): ReactElement {
  return (
    <div className="dsh-notify-config-field" role="group" aria-label={label}>
      {options.map((option) => (
        <Pill
          key={option.id}
          active={value === option.id}
          aria-pressed={value === option.id}
          onClick={() => { if (value !== option.id) onSelect(option.id); }}
        >
          {option.label}
        </Pill>
      ))}
    </div>
  );
}

function ThresholdRow({ form, t, mode, value, writable }: ConfigCardProps & {
  mode: NudgeMode;
  value: number;
  writable: boolean;
}): ReactElement {
  const label = t(mode === 'ptc' ? 'config.threshold.ptc' : 'config.threshold.native');
  const [draft, setDraft] = useState<ThresholdDraft>();
  const [toggleFailed, setToggleFailed] = useState(false);
  const draftRef = useRef<ThresholdDraft | undefined>(undefined);

  const updateDraft = (next?: ThresholdDraft): void => {
    draftRef.current = next;
    setDraft(next);
  };

  useEffect(() => {
    if (value > 0 && writable) return;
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

  return (
    <>
      <div className="dsh-notify-config-row">
        <div className="dsh-notify-config-info">
          <div className="dsh-notify-config-label">{label}</div>
          <div className="dsh-notify-config-hint">{t(mode === 'ptc' ? 'config.threshold.ptcHint' : 'config.threshold.nativeHint')}</div>
        </div>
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
                onChange={(event: ChangeEvent<HTMLInputElement>) => {
                  updateDraft({ text: event.target.value, status: 'editing' });
                }}
                onBlur={commitThreshold}
                onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
              />
              <span className="dsh-notify-config-unit">{t('config.threshold.unit')}</span>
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
      </div>
      {toggleFailed || draft?.status === 'rejected' ? (
        <div className="dsh-notify-config-error" role="status">{t('config.write.failed')}</div>
      ) : null}
    </>
  );
}

export function ConfigCard(props: ConfigCardProps): ReactElement {
  const { form, t } = props;
  const [snapshot, setSnapshot] = useState(() => form.getSnapshot());
  const [config, setConfig] = useState(() => readConfig(snapshot));
  const [error, setError] = useState<string | null>(null);
  const [bodyModeDraft, setBodyModeDraft] = useState<{ mode: BodyMode }>();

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
    return (
      <div className="dsh-notify-config">
        <div className="dsh-notify-config-note">{t(snapshot.status === 'loading' ? 'toggle.loading' : 'config.unavailable')}</div>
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

  return (
    <fieldset className="dsh-notify-config" disabled={!snapshot.writable}>
      {snapshot.writable ? null : <div className="dsh-notify-config-note">{t('toggle.readOnly')}</div>}
      <div className="dsh-notify-config-row">
        <div className="dsh-notify-config-info">
          <div className="dsh-notify-config-label">{t('config.defaultEnabled.label')}</div>
          <div className="dsh-notify-config-hint">{t('config.defaultEnabled.hint')}</div>
        </div>
        <div className="dsh-notify-config-field">
          <Switch
            checked={config.defaultEnabled}
            label={t('config.defaultEnabled.label')}
            onChange={(next: boolean) => {
              setConfig({ ...config, defaultEnabled: next });
              write('defaultEnabled', next);
            }}
          />
        </div>
      </div>
      <ThresholdRow {...props} mode="ptc" value={config.nudgeAfter.ptc} writable={snapshot.writable} />
      <ThresholdRow {...props} mode="native" value={config.nudgeAfter.native} writable={snapshot.writable} />
      <div className="dsh-notify-config-row">
        <div className="dsh-notify-config-info">
          <div className="dsh-notify-config-label">{t('config.resetOnProse.label')}</div>
          <div className="dsh-notify-config-hint">{t('config.resetOnProse.hint')}</div>
        </div>
        <div className="dsh-notify-config-field">
          <Switch
            checked={config.resetOnProse}
            label={t('config.resetOnProse.label')}
            onChange={(next: boolean) => {
              setConfig({ ...config, resetOnProse: next });
              write('resetOnProse', next);
            }}
          />
        </div>
      </div>
      <div className="dsh-notify-config-row">
        <div className="dsh-notify-config-info">
          <div className="dsh-notify-config-label">{t('config.placement.label')}</div>
          <div className="dsh-notify-config-hint">{t('config.placement.hint')}</div>
        </div>
        <ChoiceGroup
          label={t('config.placement.label')}
          value={config.cardPlacement}
          options={CARD_PLACEMENTS.map((id) => ({
            id,
            label: t(id === 'boundary' ? 'config.placement.boundary' : 'config.placement.inline'),
          }))}
          onSelect={(id) => {
            setConfig({ ...config, cardPlacement: id });
            write('cardPlacement', id);
          }}
        />
      </div>
      <div className="dsh-notify-config-row">
        <div className="dsh-notify-config-info">
          <div className="dsh-notify-config-label">{t('config.reportMode.label')}</div>
          <div className="dsh-notify-config-hint">{t('config.reportMode.hint')}</div>
        </div>
        <ChoiceGroup
          label={t('config.reportMode.label')}
          value={config.summaryOnly ? 'summary' : 'structured'}
          options={REPORT_MODES.map((id) => ({ id, label: t(REPORT_MODE_LABELS[id]) }))}
          onSelect={(id) => {
            const summary = id === 'summary';
            setConfig({ ...config, summaryOnly: summary });
            write('summaryOnly', summary);
          }}
        />
      </div>
      {config.summaryOnly ? (
        <div className="dsh-notify-config-row">
          <div className="dsh-notify-config-info">
            <div className="dsh-notify-config-label">{t('config.summaryRender.label')}</div>
            <div className="dsh-notify-config-hint">{t('config.summaryRender.hint')}</div>
          </div>
          <ChoiceGroup
            label={t('config.summaryRender.label')}
            value={config.summaryRender}
            options={SUMMARY_RENDERS.map((id) => ({ id, label: t(SUMMARY_RENDER_LABELS[id]) }))}
            onSelect={(id) => {
              setConfig({ ...config, summaryRender: id });
              write('summaryRender', id);
            }}
          />
        </div>
      ) : null}
      {config.summaryOnly ? null : (
        <div className="dsh-notify-config-row">
          <div className="dsh-notify-config-info">
            <div className="dsh-notify-config-label">{t('config.bodyMode.label')}</div>
            <div className="dsh-notify-config-hint">{t('config.bodyMode.hint')}</div>
          </div>
          <ChoiceGroup
            label={t('config.bodyMode.label')}
            value={bodyMode}
            options={BODY_MODES.map((id) => ({ id, label: t(BODY_MODE_LABELS[id]) }))}
            onSelect={(id) => { chooseBodyMode(id); }}
          />
        </div>
      )}
      {drawsCard ? (
        <div className="dsh-notify-config-row">
          <div className="dsh-notify-config-info">
            <div className="dsh-notify-config-label">{t('config.showTime.label')}</div>
            <div className="dsh-notify-config-hint">{t('config.showTime.hint')}</div>
          </div>
          <div className="dsh-notify-config-field">
            <Switch
              checked={config.showTime}
              label={t('config.showTime.label')}
              onChange={(next: boolean) => {
                setConfig({ ...config, showTime: next });
                write('showTime', next);
              }}
            />
          </div>
        </div>
      ) : null}
      {error === null ? null : <div className="dsh-notify-config-error" role="status">{error}</div>}
    </fieldset>
  );
}
