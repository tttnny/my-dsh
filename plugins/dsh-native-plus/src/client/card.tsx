import { Fragment, useMemo, useState } from 'react';
import * as React from 'react';
import { Button, MarkdownText, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type { ConfigForm } from './binding.ts';
import {
  INLINE_CODE_CHILDREN, SECTIONS, SWITCHES, defaultConfig, masterOf, normalizeConfig, type Section, type Toggle,
} from './schema.ts';
import { FEATURE_ATTRIBUTES, projectSettings } from './settings.ts';
import { NS, type Translate } from './locales.ts';
import { TranslationPanel, type TranslationPanelHandle } from './translation-panel.tsx';

const INLINE_CHILDREN = INLINE_CODE_CHILDREN
  .map((key) => SWITCHES.find((field) => field.key === key))
  .filter((field): field is Toggle => field !== undefined);

const TOP_LEVEL = SWITCHES.filter((field) => field.master !== true && !INLINE_CODE_CHILDREN.includes(field.key));

const SECTION_OF = new Map(SWITCHES.map((field) => [field.key, field.section]));

const PREVIEW_IMAGE_SRC = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='32'%3E%3Crect width='48' height='32' rx='4' fill='%23c7d2fe'/%3E%3C/svg%3E";

export interface NativePlusCardInjected {
  hooks: {
    configuration: HostObservable<Configuration>;
  };
  setField(field: string, value: boolean): Promise<boolean>;
  openTranslationSettings?(): void;
}

type Configuration = ReturnType<ConfigForm['getSnapshot']>;

interface Edit {
  value: boolean;
  phase: 'saving' | 'failed';
}

const hintId = (key: string): string => `dsh-np-hint-${key}`;

function Row({ title, titleId, hint, describedBy, children }: {
  titleId?: string | undefined;
  title: string;
  hint?: string | undefined;
  describedBy?: string | undefined;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="dsh-np-row">
      <div className="dsh-np-row-text">
        <div className="dsh-np-row-title" id={titleId}>{title}</div>
        {hint !== undefined && <p className="dsh-np-row-hint" id={describedBy}>{hint}</p>}
      </div>
      <div className="dsh-np-row-field">{children}</div>
    </div>
  );
}

function Alert({ text, action, disabled, onRetry }: {
  text: string;
  action: string;
  disabled: boolean;
  onRetry: () => void;
}): React.ReactElement {
  return (
    <div className="dsh-np-alert">
      <p className="dsh-np-alert-text" role="alert">{text}</p>
      <Button size="sm" variant="outline" disabled={disabled} onClick={onRetry}>{action}</Button>
    </div>
  );
}

export function NativePlusCard(
  props: PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof NS> & InjectFace<NativePlusCardInjected> & {
    preferences?: { dirty: boolean; saving: boolean };
    panel?: TranslationPanelHandle;
  },
): React.ReactElement {
  const { useConfiguration, setField, preferences, panel, openTranslationSettings } = props;
  const t: Translate = (key, params) => (props as unknown as {
    t: (k: string, p?: Record<string, unknown>) => string;
  }).t(key, params);
  const snapshot: Configuration = useConfiguration((value: Configuration) => value);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const copyLabel = t('preview.copy');
  const copiedLabel = t('preview.copied');
  const footnotes = t('preview.footnotes');
  const labels = useMemo(() => ({ code: { copyLabel, copiedLabel }, footnotes }), [copyLabel, copiedLabel, footnotes]);

  if (snapshot.status !== 'ready') {
    return <p className="dsh-np-state">{t(`state.${snapshot.status}`)}</p>;
  }

  const saved = normalizeConfig(snapshot.value);
  const current = { ...saved };
  const failed = Object.entries(edits).filter(([, edit]) => edit.phase === 'failed');
  const disabled = !snapshot.writable || !!preferences?.saving || Object.values(edits).some((edit) => edit.phase === 'saving');
  for (const [key, edit] of Object.entries(edits)) current[key] = edit.value;
  const previewAttributes = Object.fromEntries(Object.entries(projectSettings(current).attributes)
    .filter(([attribute, value]) => value !== null && attribute !== FEATURE_ATTRIBUTES.headerTabs));

  const write = async (changes: [string, boolean][]): Promise<void> => {
    const api = panel?.state.getSnapshot();
    if (api?.saving || ((preferences?.dirty || api?.dirty) && !window.confirm(t('translation.discardChanges')))) return;
    setEdits((previous) => {
      const next = { ...previous };
      for (const [key, value] of changes) next[key] = { value, phase: 'saving' };
      return next;
    });
    for (const [key, value] of changes) {
      const saved = await setField(key, value).catch(() => false);
      setEdits((previous) => {
        const next = { ...previous };
        if (saved) delete next[key];
        else next[key] = { value, phase: 'failed' };
        return next;
      });
    }
  };

  const resetDefaults = async (): Promise<void> => {
    const defaults = defaultConfig();
    const changes = SWITCHES
      .filter((field) => field.section !== 'translation' && saved[field.key] !== defaults[field.key])
      .map((field) => [field.key, defaults[field.key]] as [string, boolean]);
    setEdits({});
    if (changes.length > 0) await write(changes);
  };

  const renderSwitch = (field: Toggle, locked = false, describedBy?: string): React.ReactElement => (
    <Switch label={t(field.label)} checked={(field.section === 'translation' ? saved : current)[field.key] === true}
      disabled={disabled || locked}
      describedBy={describedBy}
      onChange={(next: boolean) => { void write([[field.key, next]]); }} />
  );

  const failedIn = (section: Section): [string, Edit][] =>
    failed.filter(([key]) => SECTION_OF.get(key) === section);

  return (
    <div className="dsh-np-form">
      {!snapshot.writable && <p className="dsh-np-state dsh-np-readonly" role="status">{t('state.readOnly')}</p>}
      {SECTIONS.filter(section => (section === 'translation') === !!preferences).map((section) => {
        const master = masterOf(section);
        const sectionOn = master === undefined || current[master.key] === true;
        const groupFailed = failedIn(section);
        const titleId = `dsh-np-group-${section}`;
        return (
          <section key={section} className="dsh-np-group" aria-labelledby={titleId}>
            {master !== undefined && (
              <div className="dsh-np-group-head">
                <h3 className="dsh-np-group-title" id={titleId}>{t(master.label)}</h3>
                <Switch
                  label={t(`master.${section}`)}
                  checked={sectionOn}
                  disabled={disabled}
                  onChange={(next: boolean) => { void write([[master.key, next]]); }}
                />
              </div>
            )}
            <div className="dsh-np-card">
              {TOP_LEVEL.filter((field) => field.section === section).map((field, index) => {
                const hint = field.hint === undefined ? undefined : t(field.hint);
                const describedBy = field.hint === undefined ? undefined : hintId(field.key);
                return (
                  <Fragment key={field.key}>
                    <Row title={t(field.label)} titleId={!master && index === 0 ? titleId : undefined}
                      hint={hint} describedBy={describedBy}>
                      {renderSwitch(field, !sectionOn, describedBy)}
                    </Row>
                    {field.key === 'inlineCode' && current.inlineCode === true && (
                      <div className="dsh-np-subrows">
                        {INLINE_CHILDREN.map((child) => (
                          <Row key={child.key} title={t(child.label)}>
                            {renderSwitch(child, !sectionOn)}
                          </Row>
                        ))}
                      </div>
                    )}
                  </Fragment>
                );
              })}
              {section === 'translation' && saved.thirdPartyTranslation && panel && (
                <TranslationPanel t={t} panel={panel} />
              )}
              {groupFailed.length > 0 && (
                <Alert
                  text={t(section === 'translation' ? 'state.translationSaveFailed' : 'state.saveFailed')}
                  action={t('action.retry')}
                  disabled={disabled}
                  onRetry={() => { void write(groupFailed.map(([key, edit]) => [key, edit.value])); }}
                />
              )}
            </div>
          </section>
        );
      })}
      {!preferences && (
        <div className="dsh-np-translation-status">
          <span className="dsh-np-translation-status-label">{t('translationStatus.label')}</span>
          <span className="dsh-np-translation-status-state">
            {t(saved.thirdPartyTranslation ? 'translationStatus.on' : 'translationStatus.off')}
          </span>
          {openTranslationSettings !== undefined && (
            <span className="dsh-np-translation-status-open">
              <Button size="sm" variant="outline" onClick={openTranslationSettings}>
                {t('translationStatus.open')}
              </Button>
            </span>
          )}
        </div>
      )}
      {!preferences && <section className="dsh-np-group" aria-labelledby="dsh-np-group-preview">
        <div className="dsh-np-group-head">
          <h3 className="dsh-np-group-title" id="dsh-np-group-preview">{t('preview.title')}</h3>
        </div>
        <div className="dsh-np-card">
          <div className="dsh-np-preview" {...previewAttributes}>
            <MarkdownText text={t('preview.markdown')} labels={labels} />
            <div className="dsh-np-preview-samples">
              <img className="dsh-np-preview-image" alt={t('preview.imageAlt')} width={48} height={32} src={PREVIEW_IMAGE_SRC} />
              <span className="dsh-np-preview-sample" data-changed-files="">{t('preview.changedFiles')}</span>
              <span className="dsh-np-preview-sample" data-presented-file="">{t('preview.presentedFile')}</span>
            </div>
          </div>
          <div className="dsh-np-preview-actions">
            <Button variant="outline" size="sm" disabled={disabled} onClick={() => { void resetDefaults(); }}>
              {t('action.resetDefaults')}
            </Button>
          </div>
        </div>
      </section>}
    </div>
  );
}
