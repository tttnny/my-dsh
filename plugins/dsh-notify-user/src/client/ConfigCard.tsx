import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, KeyboardEvent, ReactElement } from 'react';
import { Input, Pill, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import {
  CARD_PLACEMENTS,
  DEFAULT_NUDGE_AFTER,
  MAX_NUDGE_AFTER,
  SUMMARY_RENDERS,
  enqueueConfigWrite,
  readConfig,
  type ClientConfig,
  type ConfigForm,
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

function writeThreshold(form: ConfigForm, next: number): Promise<boolean> {
  return enqueueConfigWrite(form, async () => {
    const snapshot = form.getSnapshot();
    if (snapshot.status !== 'ready') return false;
    const current = readConfig(snapshot)?.nudgeAfter;
    if (current === undefined || current === 0) return false;
    return current === next || await form.mutate([
      { op: 'set', path: ['nudgeAfter'], value: next },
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

export function ConfigCard(props: ConfigCardProps): ReactElement {
  const { form, t } = props;
  const [config, setConfig] = useState(() => readConfig(form.getSnapshot()));
  const [draft, setDraft] = useState<ThresholdDraft>();
  const [error, setError] = useState<string | null>(null);
  const [bodyModeDraft, setBodyModeDraft] = useState<{ mode: BodyMode }>();
  const draftRef = useRef<ThresholdDraft | undefined>(undefined);

  const updateDraft = (next?: ThresholdDraft): void => {
    draftRef.current = next;
    setDraft(next);
  };

  const enqueue = async (operation: () => Promise<boolean>): Promise<void> => {
    const accepted = await enqueueConfigWrite(form, operation).catch(() => false);
    setError(accepted ? null : t('config.write.failed'));
  };

  useEffect(() => {
    const sync = (): void => {
      const next = readConfig(form.getSnapshot());
      setConfig(next);
      if (next?.nudgeAfter === 0 && draftRef.current !== undefined) {
        draftRef.current = undefined;
        setDraft(undefined);
      }
    };
    sync();
    return form.subscribe(sync);
  }, [form]);

  useEffect(() => () => {
    const draft = draftRef.current;
    if (draft?.status !== 'editing') return;
    const next = parseThreshold(draft.text);
    if (next !== undefined) void writeThreshold(form, next).catch(() => false);
  }, [form]);

  if (config === undefined) {
    return (
      <div className="dsh-notify-config">
        <div className="dsh-notify-config-note">{t('config.unavailable')}</div>
      </div>
    );
  }

  const bodyMode = bodyModeDraft?.mode ?? bodyModeOf(config);
  const drawsCard = !(config.summaryOnly && config.summaryRender === 'prose');
  const displayedError = draft?.status === 'rejected' ? t('config.write.failed') : error;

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

  const commitThreshold = (): void => {
    const current = draftRef.current;
    if (current === undefined || current.status === 'pending') return;
    const next = parseThreshold(current.text);
    if (next === undefined || config.nudgeAfter === 0) {
      updateDraft();
      return;
    }
    const pending: ThresholdDraft = { ...current, status: 'pending' };
    updateDraft(pending);
    void writeThreshold(form, next).catch(() => false).then((accepted) => {
      if (draftRef.current !== pending) return;
      updateDraft(accepted ? undefined : { ...pending, status: 'rejected' });
    });
  };

  return (
    <div className="dsh-notify-config">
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
      <div className="dsh-notify-config-row">
        <div className="dsh-notify-config-info">
          <div className="dsh-notify-config-label">{t('config.nudgeEnabled.label')}</div>
          <div className="dsh-notify-config-hint">{t('config.nudgeEnabled.hint')}</div>
        </div>
        <div className="dsh-notify-config-field">
          <Switch
            checked={config.nudgeAfter > 0}
            label={t('config.nudgeEnabled.label')}
            onChange={(next: boolean) => { write('nudgeAfter', next ? DEFAULT_NUDGE_AFTER : 0); }}
          />
        </div>
      </div>
      {config.nudgeAfter > 0 ? <div className="dsh-notify-config-row">
        <div className="dsh-notify-config-info">
          <div className="dsh-notify-config-label">{t('config.threshold.label')}</div>
          <div className="dsh-notify-config-hint">{t('config.threshold.hint')}</div>
        </div>
        <div className="dsh-notify-config-field">
          <Input
            className="dsh-notify-config-input"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_NUDGE_AFTER}
            step={1}
            value={draft?.text ?? String(config.nudgeAfter)}
            aria-label={t('config.threshold.label')}
            onChange={(event: ChangeEvent<HTMLInputElement>) => {
              updateDraft({ text: event.target.value, status: 'editing' });
            }}
            onBlur={commitThreshold}
            onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
          <span className="dsh-notify-config-unit">{t('config.threshold.unit')}</span>
        </div>
      </div> : null}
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
      {displayedError === null ? null : <div className="dsh-notify-config-error" role="status">{displayedError}</div>}
    </div>
  );
}
