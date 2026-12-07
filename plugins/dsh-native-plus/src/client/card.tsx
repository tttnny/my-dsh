import { Fragment, useMemo, useState } from 'react';
import * as React from 'react';
import { Button, MarkdownText, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type { ConfigForm } from './binding.ts';
import { INLINE_CODE_CHILDREN, SWITCHES, normalizeConfig, type Toggle } from './schema.ts';
import { projectSettings } from './settings.ts';
import { NS } from './locales.ts';

type Translate = (key: string) => string;

const INLINE_CHILDREN = INLINE_CODE_CHILDREN
  .map((key) => SWITCHES.find((field) => field.key === key))
  .filter((field): field is Toggle => field !== undefined);

const TOP_LEVEL = SWITCHES.filter((field) => !INLINE_CODE_CHILDREN.includes(field.key));
const SECTIONS = ['header', 'markdown'] as const;

export interface NativePlusCardInjected {
  hooks: { configuration: HostObservable<Configuration> };
  setField(field: string, value: boolean): Promise<boolean>;
}

type Configuration = ReturnType<ConfigForm['getSnapshot']>;

interface Edit {
  value: boolean;
  phase: 'saving' | 'failed';
}

function Row({ title, hint, children }: {
  title: string;
  hint?: string | undefined;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="dsh-np-row">
      <div className="dsh-np-row-info">
        <div className="dsh-np-row-title">{title}</div>
        {hint !== undefined && <div className="dsh-np-row-hint">{hint}</div>}
      </div>
      <div className="dsh-np-row-field">{children}</div>
    </div>
  );
}

export function NativePlusCard(
  props: PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof NS> & InjectFace<NativePlusCardInjected>,
): React.ReactElement {
  const { useConfiguration, setField } = props;
  const t: Translate = (key: string) => (props as unknown as { t: (k: string) => string }).t(key);
  const snapshot: Configuration = useConfiguration((value: Configuration) => value);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const copyLabel = t('preview.copy');
  const copiedLabel = t('preview.copied');
  const footnotes = t('preview.footnotes');
  const labels = useMemo(() => ({ code: { copyLabel, copiedLabel }, footnotes }), [copyLabel, copiedLabel, footnotes]);

  if (snapshot.status !== 'ready') {
    return <div className="dsh-np-card"><div className="dsh-np-empty">{t(`state.${snapshot.status}`)}</div></div>;
  }

  const current = normalizeConfig(snapshot.value);
  const failed = Object.entries(edits).filter(([, edit]) => edit.phase === 'failed');
  const disabled = !snapshot.writable || Object.values(edits).some((edit) => edit.phase === 'saving');
  for (const [key, edit] of Object.entries(edits)) current[key] = edit.value;
  const previewAttributes = Object.fromEntries(Object.entries(projectSettings(current).attributes)
    .filter(([, value]) => value !== null));

  const write = async (changes: [string, boolean][]): Promise<void> => {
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

  const renderSwitch = (field: Toggle): React.ReactElement => (
    <Switch label={t(field.label)} checked={current[field.key] === true}
      disabled={disabled}
      onChange={(next: boolean) => { void write([[field.key, next]]); }} />
  );

  return (
    <div className="dsh-np-card">
      {SECTIONS.map((section) => (
        <section key={section} className="dsh-np-section">
          <h3 className="dsh-np-section-title">{t(`section.${section}`)}</h3>
          <div className="dsh-np-rows">
            {TOP_LEVEL.filter((field) => field.section === section).map((field) => (
              <Fragment key={field.key}>
                <Row
                  title={t(field.label)}
                  hint={field.hint === undefined ? undefined : t(field.hint)}
                >
                  {renderSwitch(field)}
                </Row>
                {field.key === 'inlineCode' && current.inlineCode === true && (
                  <div className="dsh-np-subrows">
                    {INLINE_CHILDREN.map((child) => (
                      <Row key={child.key} title={t(child.label)}>
                        {renderSwitch(child)}
                      </Row>
                    ))}
                  </div>
                )}
              </Fragment>
            ))}
          </div>
        </section>
      ))}
      {failed.length > 0 && (
        <div className="dsh-np-feedback">
          <span role="alert">{t('state.saveFailed')}</span>
          <Button size="sm" disabled={disabled} onClick={() => {
            void write(failed.map(([key, edit]) => [key, edit.value]));
          }}>{t('action.retry')}</Button>
        </div>
      )}
      <section aria-label={t('preview.title')}>
        <h3 className="dsh-np-preview-title">{t('preview.title')}</h3>
        <div className="dsh-np-preview" {...previewAttributes}>
          <MarkdownText text={t('preview.markdown')} labels={labels} />
        </div>
      </section>
    </div>
  );
}
