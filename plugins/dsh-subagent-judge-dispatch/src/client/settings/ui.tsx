import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import { Button, CodeBlock, Input, Menu, Modal, SegmentedTabs, Switch, writeClipboard } from '@deepseek-ai/dsh-client-ui-primitives';
import controlsCss from '../../../../../tools/ui/config-controls.css';
import { TAKEOVER_MODES } from '../../contract.ts';
import { judgeOrigin } from '../../server/credentials.ts';
import { isInsecureHttpEndpoint } from '../../server/endpoint.ts';
import { en, NS } from '../locales.ts';
import { LogPanel, LOG_PANEL_CSS } from './LogPanel.tsx';
import { FixedModelPicker, RulesList, RULES_LIST_CSS } from './RulesList.tsx';
import {
  createDispatchRemote, dispatchCardStore, exportJudgeJson, exportRowsJson, fixedModelProblem,
  parseJudgeJson, parseRowsJson, planRowsImport, SETTINGS_NAMESPACE,
  ruleModelProblem,
  type CredentialsRemoteLike, type JudgeConfigDraft, type ModelsRemoteLike, type PageState, type Section, type TypeRowDraft,
} from './store.ts';

const CARD_CSS = `
.dsh-judge-card { display: flex; flex-direction: column; gap: 16px; box-sizing: border-box; width: 100%; color: var(--dsw-alias-label-primary); container-type: inline-size; }
.dsh-judge-panel { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.dsh-judge-summary { display: flex; align-items: center; gap: 6px; box-sizing: border-box; width: 100%; height: 34px; padding: 0 8px; border: 0; border-radius: var(--dsw-radius-md); background: transparent; color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13); text-align: start; cursor: pointer; }
.dsh-judge-summary:disabled { opacity: 0.5; cursor: default; }
.dsh-judge-summary:focus-visible { outline: none; background: var(--dsw-alias-interactive-bg-hover); }
.dsh-judge-summary-label { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.dsh-judge-summary-state, .dsh-judge-summary-chevron { flex: none; color: var(--dsw-alias-label-tertiary); }
.dsh-judge-summary-state[data-enabled] { color: var(--dsw-alias-state-business-primary); font-weight: 600; }
.dsh-judge-summary-chevron { width: 12px; height: 12px; }
.dsh-judge-pane { display: flex; flex-direction: column; min-width: 0; }
.dsh-judge-pane-row { position: relative; display: flex; align-items: center; justify-content: space-between; gap: 16px; min-height: 34px; padding: 0 8px; border-radius: var(--dsw-radius-md); color: var(--dsw-alias-label-primary); font: var(--dsw-font-xs-13); }
.dsh-judge-pane-label { min-width: 0; overflow-wrap: anywhere; }
.dsh-judge-pane-row .dsh-judge-pane-toggle { position: static; flex: none; }
.dsh-judge-pane-toggle::after { content: ''; position: absolute; inset: 0; border-radius: var(--dsw-radius-md); }
.dsh-judge-pane-row:has(.dsh-judge-pane-toggle:focus-visible) { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-judge-pane-summary, .dsh-judge-pane-desc { margin: 0; padding: 4px 8px; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); overflow-wrap: anywhere; }
.dsh-judge-pane-action { display: flex; padding: 4px 0 0; }
.dsh-judge-pane-config { display: flex; align-items: center; justify-content: flex-start; box-sizing: border-box; width: 100%; height: 34px; padding: 6px 8px; border: 0; border-radius: var(--dsw-radius-md); background: transparent; color: var(--dsw-alias-label-primary); cursor: pointer; font: var(--dsw-font-xs-13); text-align: start; }
.dsh-judge-pane-config:focus-visible { outline: none; background: var(--dsw-alias-interactive-bg-hover); }
@media (hover: hover) { .dsh-judge-pane-config:hover { background: var(--dsw-alias-interactive-bg-hover); } }
@media (hover: hover) {
  .dsh-judge-summary:not(:disabled):hover, .dsh-judge-pane-row:has(.dsh-judge-pane-toggle:not(:disabled)):hover { background: var(--dsw-alias-interactive-bg-hover); }
}
.dsh-judge-section { display: flex; flex-direction: column; gap: 14px; min-width: 0; padding: 16px 18px; border: 0.5px solid var(--dsw-alias-settings-card-stroke); border-radius: var(--dsw-radius-xl); background: var(--dsw-alias-settings-card-fill); }
.dsh-judge-head, .dsh-judge-actions, .dsh-judge-feedback, .dsh-judge-status { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; }
.dsh-judge-head { justify-content: space-between; }
.dsh-judge-title { margin: 0; font: var(--dsw-font-s-strong-14); }
.dsh-judge-desc { margin: 0; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); overflow-wrap: anywhere; }
.dsh-judge-status { gap: 6px 14px; }
.dsh-judge-status strong { font: var(--dsw-font-xs-strong-13); }
.dsh-judge-status[data-ready='true'] strong, .dsh-judge-note-ok { color: var(--dsw-alias-state-success-primary); }
.dsh-judge-note-bad { color: var(--dsw-alias-state-error-primary); }
.dsh-judge-checklist { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; }
.dsh-judge-checklist li { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dsh-judge-fields { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; }
.dsh-judge-field-group { display: grid; align-content: start; min-width: 0; gap: 5px; font: var(--dsw-font-xs-13); }
.dsh-judge-field-label { font: var(--dsw-font-xs-strong-13); }
.dsh-judge-field-group > .my-dsh-choice { justify-self: start; }
.dsh-judge-mode-line { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; min-width: 0; }
.dsh-judge-mode-line > .my-dsh-choice { justify-self: start; }
.dsh-judge-mode-desc { flex: 1 1 240px; min-width: 0; }
.dsh-judge-field { display: flex; box-sizing: border-box; width: 100%; min-width: 0; }
.dsh-judge-field input { box-sizing: border-box; width: 100%; min-width: 0; }
.dsh-judge-fixed-model { display: grid; gap: 8px; min-width: 0; }
.dsh-judge-switch-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.dsh-judge-switch-row > div { min-width: 0; }
.dsh-judge-sample-text, .dsh-judge-paste { box-sizing: border-box; width: 100%; resize: vertical; border: 0; box-shadow: var(--dsw-elevation-soft); border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); color: inherit; padding: 8px 10px; }
.dsh-judge-sample-text { min-height: 5rem; max-height: 40vh; font: var(--dsw-font-xs-13); }
.dsh-judge-sample-disclosure { display: grid; gap: 4px; }
.dsh-judge-paste { min-height: 10rem; max-height: 45vh; font: var(--dsw-font-markdown-code-block); }
.dsh-judge-paste:focus-visible, .dsh-judge-sample-text:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); }
.dsh-judge-feedback { font: var(--dsw-font-xxs-12); overflow-wrap: anywhere; }
.dsh-judge-sample-result { display: grid; gap: 4px; padding: 10px 0 0; border-top: 0.5px solid var(--dsw-alias-border-l3); }
.dsh-judge-sample-result strong { font: var(--dsw-font-xs-strong-13); }
.dsh-judge-modal { width: min(760px, 100%); max-height: min(85vh, 100%); --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2); --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-bg-l3); }
.dsh-judge-prompt { max-height: 58vh; overflow: auto; }
.dsh-judge-prompt pre { white-space: pre-wrap; overflow-wrap: anywhere; }
.dsh-judge-import-changes { margin: 8px 0 0; padding-inline-start: 20px; max-block-size: 40vh; overflow: auto; overflow-wrap: anywhere; font: var(--dsw-font-xs-13); }
@container (max-width: 580px) {
  .dsh-judge-fields { grid-template-columns: minmax(0, 1fr); }
  .dsh-judge-section { padding: 13px; }
}
`;

const STYLE_ID = 'dsh-subagent-judge-dispatch-styles';
const PLUGIN_NAME = '@lynn123411/dsh-subagent-judge-dispatch';

export function injectCardStyles(): () => void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID) !== null) return () => {};
  const element = document.createElement('style');
  element.id = STYLE_ID;
  element.dataset.plugin = PLUGIN_NAME;
  element.dataset.pluginCss = `${PLUGIN_NAME}/settings/ui`;
  element.textContent = controlsCss + CARD_CSS + RULES_LIST_CSS + LOG_PANEL_CSS;
  document.head.appendChild(element);
  return () => element.remove();
}

const IMPORT_ERROR_KEYS = {
  rows: { json: 'rows.importBadJson', shape: 'rows.importBadShape', empty: 'rows.importEmpty' },
  judge: { json: 'judge.importBadJson', shape: 'judge.importBadShape', empty: 'judge.importEmpty' },
} as const;

type Translate = PropsLocale<typeof NS>['t'];
type ImportSection = 'judge' | 'rows';
type ImportDraft = { section: 'judge'; value: JudgeConfigDraft } | { section: 'rows'; rows: TypeRowDraft[] };

type Probe = {
  revision: number;
  at: number;
  result: Awaited<ReturnType<typeof dispatchCardStore.probe>>;
};

const subscribe = (notify: () => void) => dispatchCardStore.subscribe(notify);
const getState = () => dispatchCardStore.getState();
const commitJudge = () => { void dispatchCardStore.commit('judge'); };

function connectionDirty(state: PageState): boolean {
  return state.endpointUrl !== state.committed.endpointUrl || state.judgeModel !== state.committed.judgeModel
    || state.key.text.trim() !== '' || state.key.failed;
}

function sameRows(left: readonly TypeRowDraft[], right: readonly TypeRowDraft[]): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function saveFeedback(state: PageState, section: Section, t: Translate, showSaved = true): ReactElement | null {
  if (!state.available) return null;
  const saving = state.writing === section;
  const error = state.writeErrors[section];
  if (error) return (
    <div className="dsh-judge-feedback">
      <span className="dsh-judge-note-bad" role="alert">{t('write.failed').replace('{error}', error)}</span>
      <Button size="sm" variant="outline" disabled={!state.writable || saving} onClick={() => void dispatchCardStore.commit(section)}>{t(saving ? 'write.saving' : 'write.retry')}</Button>
    </div>
  );
  if (saving) return <div className="dsh-judge-feedback dsh-judge-desc" role="status">{t('write.saving')}</div>;
  if (!state.writable) return null;
  const pending = section === 'rows' ? !sameRows(state.rows, state.committed.rows)
    : section === 'judge' ? connectionDirty(state) || state.enabled !== state.committed.enabled
      : section === 'fixedRoute' ? JSON.stringify(state.fixedRoute) !== JSON.stringify(state.committed.fixedRoute)
      : state[section] !== state.committed[section];
  if (!pending && !showSaved) return null;
  return <div className="dsh-judge-feedback dsh-judge-desc" role="status">{t(pending ? 'write.pending' : 'write.saved')}</div>;
}

function connectionImportChanges(value: JudgeConfigDraft, state: PageState, t: Translate): string[] {
  const changes = [];
  if (state.endpointUrl.trim() !== value.endpointUrl.trim()) {
    const before = judgeOrigin(state.endpointUrl);
    const after = judgeOrigin(value.endpointUrl);
    changes.push(before === after ? t('import.addressEdited') : t('import.addressChange')
      .replace('{before}', before ?? t('import.emptyValue'))
      .replace('{after}', after ?? t('import.emptyValue')));
  }
  if (state.judgeModel !== value.judgeModel) {
    changes.push(t('import.modelChange')
      .replace('{before}', state.judgeModel || t('import.emptyValue'))
      .replace('{after}', value.judgeModel || t('import.emptyValue')));
  }
  return changes;
}

function importRuleLabel(row: TypeRowDraft, t: Translate): string {
  const route = [row.provider, row.model].filter(Boolean).join('/');
  const effort = row.useDefaultEffort ? t('rows.effortDefault') : row.effort;
  return [row.description.trim() || t('import.emptyRule'), route, effort, row.enabled ? '' : t('rows.disabled')].filter(Boolean).join(' · ');
}

function ruleImportChanges(plan: ReturnType<typeof planRowsImport>, state: PageState, preserveUnlisted: boolean, t: Translate): string[] {
  if (sameRows(state.rows, plan.rows)) return [];
  if (!plan.added.length && (!plan.unlisted.length || preserveUnlisted)) return [t('import.rowsMoved')];
  const changes = plan.added.map(row => t('import.ruleAdded').replace('{rule}', () => importRuleLabel(row, t)));
  changes.push(...plan.unlisted.map(row => t(preserveUnlisted ? 'import.ruleKept' : 'import.ruleRemoved')
    .replace('{rule}', () => importRuleLabel(row, t))));
  return changes;
}

export function JudgeDispatchPanel(props: PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof NS>): ReactElement {
  const { t } = props;
  const state = useSyncExternalStore(subscribe, getState);
  const [tab, setTab] = useState<'design' | 'log'>('design');
  const [menu, setMenu] = useState<ImportSection | 'takeover' | null>(null);
  const takeoverTrigger = useRef<HTMLButtonElement | null>(null);
  const takeoverMenuOpen = menu === 'takeover' && state.writable;
  const [importSection, setImportSection] = useState<ImportSection | null>(null);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState('');
  const [importDraft, setImportDraft] = useState<ImportDraft | null>(null);
  const [preserveUnlisted, setPreserveUnlisted] = useState(true);
  const [copyNote, setCopyNote] = useState<{ ok: boolean; section: ImportSection } | null>(null);
  const [probing, setProbing] = useState(false);
  const [probe, setProbe] = useState<Probe | null>(null);
  const [sample, setSample] = useState({ text: '', label: '' });
  const [sampling, setSampling] = useState(false);
  const [sampleResult, setSampleResult] = useState<{
    input: typeof sample; revision: number; rows: TypeRowDraft[]; result: Awaited<ReturnType<typeof dispatchCardStore.sample>>;
  } | null>(null);
  const [preview, setPreview] = useState<{ body: string | null; origin?: string; sample: boolean; writeFailed?: boolean } | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const previewButton = useRef<HTMLButtonElement | null>(null);

  useEffect(() => () => { void dispatchCardStore.flush(); }, []);
  useEffect(() => { void dispatchCardStore.loadModels(); }, []);
  useEffect(() => {
    if (tab !== 'log') return;
    void dispatchCardStore.refreshLog();
    const onFocus = () => { void dispatchCardStore.refreshLog({ silent: true }); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [tab]);

  const reasonText = (reason?: string) => {
    const key = `reason.${reason ?? 'other'}`;
    return Object.hasOwn(en, key) ? t(key as never) : t('reason.unknown');
  };
  const origin = judgeOrigin(state.endpointUrl);
  const savedOrigin = judgeOrigin(state.committed.endpointUrl);
  const keyConfigured = origin === savedOrigin && state.key.configured;
  const usableCount = state.committed.rows.filter(row =>
    dispatchCardStore.rowUsable(row) && ruleModelProblem(state, row) === undefined).length;
  const fixedMode = state.takeoverMode === 'fixed';
  const rewriteTitle = t(fixedMode ? 'switch.rewrite.fixedTitle' : 'switch.rewrite.title');
  const rewriteDesc = t(fixedMode ? 'switch.rewrite.fixedDesc' : 'switch.rewrite.desc');
  const insecureEndpoint = isInsecureHttpEndpoint(state.endpointUrl);
  const fixedRoute = state.committed.fixedRoute;
  const fixedChosen = fixedRoute.provider.trim() !== '' && fixedRoute.model.trim() !== ''
    && (fixedRoute.useDefaultEffort === true || fixedRoute.effort.trim() !== '');
  const fixedProblem = fixedModelProblem(state, fixedRoute);
  const fixedRouteText = [fixedRoute.provider, fixedRoute.model,
    fixedRoute.useDefaultEffort ? t('rows.effortDefault') : fixedRoute.effort].filter(Boolean).join(' · ');
  const issues: { text: string; target?: string; retry?: boolean }[] = [];
  if (!state.available && state.configError !== undefined) {
    issues.push({ text: t('ready.configError').replace('{error}', state.configError === '' ? t('ready.configErrorUnknown') : state.configError) });
  } else if (!state.available) issues.push({ text: t('ready.loading') });
  else if (fixedMode) {
    if (!fixedChosen) issues.push({ text: t('ready.fixedModel'), target: 'judge-fixed-model' });
    else if (fixedProblem === 'model-unavailable') issues.push({ text: t('rows.hintModelUnavailable'), target: 'judge-fixed-model' });
    else if (fixedProblem === 'effort-not-supported') issues.push({ text: t('rows.hintEffortUnavailable'), target: 'judge-fixed-model' });
  } else {
    if (!savedOrigin) issues.push({ text: t('ready.address'), target: 'judge-service-address' });
    if (!state.committed.judgeModel.trim()) issues.push({ text: t('ready.model'), target: 'judge-service-model' });
    if (state.catalogStatus === 'loading') issues.push({ text: t('ready.catalogLoading'), target: 'judge-rules-title' });
    else if (state.catalogStatus === 'unavailable') issues.push({ text: t('ready.catalogUnavailable'), target: 'judge-rules-title', retry: true });
    else if (usableCount === 0) issues.push({ text: t('ready.rules'), target: 'judge-rules-title' });
  }
  const focusSetupTarget = (targetId?: string) => {
    if (targetId === undefined) return;
    const target = document.getElementById(targetId);
    if (target === null) return;
    target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    target.focus({ preventScroll: true });
  };
  const setupReady = issues.length === 0 && state.catalogStatus === 'ready';
  const count = t('ready.count').replace('{used}', String(usableCount)).replace('{total}', String(state.committed.rows.length));
  const probeStale = probe !== null && (connectionDirty(state) || probe.revision !== state.connectionRevision);
  const result = sampleResult?.input === sample && sampleResult.revision === state.connectionRevision
    && sameRows(sampleResult.rows, state.committed.rows) ? sampleResult.result : undefined;

  const closeImport = () => { setImportSection(null); setImportDraft(null); };
  const showImport = (section: ImportSection) => {
    setImportSection(section);
    setImportText('');
    setImportError('');
    setImportDraft(null);
    setPreserveUnlisted(true);
    setCopyNote(null);
  };
  const reviewImport = () => {
    if (importSection === 'judge') {
      const parsed = parseJudgeJson(importText);
      if (parsed.ok) setImportDraft({ section: 'judge', value: parsed.value });
      else setImportError(t(IMPORT_ERROR_KEYS.judge[parsed.error]));
    } else if (importSection === 'rows') {
      const parsed = parseRowsJson(importText);
      if (parsed.ok) setImportDraft({ section: 'rows', rows: parsed.rows });
      else setImportError(t(IMPORT_ERROR_KEYS.rows[parsed.error]));
    }
  };
  const applyImport = () => {
    const latest = getState();
    if (!latest.writable || importDraft === null) return;
    const changed = importDraft.section === 'rows' ? !sameRows(latest.rows, state.rows)
      : latest.endpointUrl !== state.endpointUrl || latest.judgeModel !== state.judgeModel;
    if (changed) {
      setImportError(t('import.updated'));
      return;
    }
    if (importDraft.section === 'judge') dispatchCardStore.replaceJudgeConfig(importDraft.value);
    else dispatchCardStore.replaceRows(importDraft.rows, preserveUnlisted);
    closeImport();
  };
  const plan = importDraft?.section === 'rows' ? planRowsImport(state.rows, importDraft.rows, preserveUnlisted) : null;
  const changes = plan ? ruleImportChanges(plan, state, preserveUnlisted, t)
    : importDraft?.section === 'judge' ? connectionImportChanges(importDraft.value, state, t) : [];

  const transfer = (section: ImportSection) => (
    <Menu open={menu === section} onClose={() => setMenu(null)} portal autoFocus
      anchor={<Button className="my-dsh-menu" variant="outline" aria-haspopup="menu" aria-expanded={menu === section} onClick={() => setMenu(menu === section ? null : section)}>
        {t(`transfer.${section}`)}
      </Button>}
      items={[
        ...(state.writable ? [{ id: 'import', label: t(section === 'judge' ? 'judge.importOpen' : 'rows.importOpen') }] : []),
        { id: 'export', label: t(section === 'judge' ? 'judge.export' : 'rows.export') },
      ]}
      onSelect={(id) => {
        setMenu(null);
        if (id === 'import') showImport(section);
        else if (id === 'export') {
          const draft = getState();
          void writeClipboard(section === 'judge' ? exportJudgeJson(draft) : exportRowsJson(draft.rows))
            .then(ok => setCopyNote({ ok, section }));
        }
      }} />
  );
  const copied = (section: ImportSection) => copyNote?.section === section && (
    <div className={`dsh-judge-feedback ${copyNote.ok ? 'dsh-judge-note-ok' : 'dsh-judge-note-bad'}`} role="status">
      {t(section === 'judge' ? copyNote.ok ? 'judge.exported' : 'judge.exportFailed' : copyNote.ok ? 'rows.exported' : 'rows.exportFailed')}
    </div>
  );

  const runProbe = async () => {
    setProbing(true);
    try {
      await dispatchCardStore.commit('judge');
      const snapshot = getState();
      if (connectionDirty(snapshot) || snapshot.writeErrors.judge) return;
      const result = await dispatchCardStore.probe();
      setProbe({ revision: snapshot.connectionRevision, result, at: Date.now() });
    } finally { setProbing(false); }
  };
  const prepareSample = async (): Promise<{ state: PageState; writeFailed: boolean }> => {
    void dispatchCardStore.commit('judge');
    await dispatchCardStore.commit('rows');
    const current = getState();
    return { state: current, writeFailed: connectionDirty(current) || !sameRows(current.rows, current.committed.rows) };
  };
  const openPreview = async () => {
    setPreviewing(true);
    try {
      const { state: snapshot, writeFailed } = await prepareSample();
      const body = writeFailed ? null : await dispatchCardStore.preview(sample.text, sample.label);
      setPreview({ body, writeFailed, origin: judgeOrigin(snapshot.committed.endpointUrl), sample: !!(sample.text || sample.label) });
    } finally { setPreviewing(false); }
  };
  const runSample = async () => {
    if (origin === undefined) return;
    setSampling(true);
    setSampleResult(null);
    try {
      const { state: snapshot, writeFailed } = await prepareSample();
      const result = writeFailed ? { ok: false as const, reason: 'write' as const }
        : await dispatchCardStore.sample(sample.text, sample.label, origin);
      setSampleResult({ input: sample, revision: snapshot.connectionRevision, rows: snapshot.committed.rows, result });
    } finally { setSampling(false); }
  };

  const settings = (
    <div className="dsh-judge-panel">
      <section className="dsh-judge-section" aria-label={t('ready.label')}>
        <div className="dsh-judge-status" data-ready={setupReady && state.committed.enabled}>
          <strong>{t(!setupReady ? 'ready.needsSetup' : state.committed.enabled ? 'ready.ready' : 'ready.off')}</strong>
          {state.available
            && <span className="dsh-judge-desc">{fixedMode ? fixedRouteText || t('fixedModel.none') : count}</span>}
        </div>
        {issues.length > 0 && (
          <ul className="dsh-judge-checklist">
            {issues.map(issue => (
              <li key={issue.text}>
                <span className="dsh-judge-desc">{issue.text}</span>
                {issue.target !== undefined && (
                  <Button size="sm" variant="ghost" aria-label={`${t('ready.go')} · ${issue.text}`}
                    onClick={() => focusSetupTarget(issue.target)}>{t('ready.go')}</Button>
                )}
                {issue.retry === true && (
                  <Button size="sm" variant="outline" onClick={() => void dispatchCardStore.loadModels()}>
                    {t('rows.catalogRetry')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {state.available && !state.writable && <p className="dsh-judge-desc">{t('ready.readOnly')}</p>}
      </section>

      <section className="dsh-judge-section" aria-labelledby="judge-connection-title">
        <div className="dsh-judge-head">
          <h3 className="dsh-judge-title" id="judge-connection-title">
            {fixedMode ? t('modelSelection.title') : t('judge.title')}
          </h3>
          {!fixedMode && transfer('judge')}
        </div>
        <div className="dsh-judge-switch-row">
          <div><div className="dsh-judge-field-label">{rewriteTitle}</div><p className="dsh-judge-desc">{rewriteDesc}</p></div>
          <Switch checked={state.enabled} onChange={value => dispatchCardStore.toggle('enabled', value)} label={rewriteTitle} disabled={!state.writable} />
        </div>
        <div className="dsh-judge-field-group">
          <span id="judge-takeover-label" className="dsh-judge-field-label">{t('takeoverMode.label')}</span>
          <div className="dsh-judge-mode-line">
            <Menu className="my-dsh-choice" open={takeoverMenuOpen} onClose={() => setMenu(null)} portal autoFocus
              selectedId={state.takeoverMode}
              items={TAKEOVER_MODES.map(mode => ({ id: mode, label: t(`takeoverMode.${mode}`) }))}
              anchor={<Button ref={takeoverTrigger} variant="outline" className="my-dsh-menu dsh-judge-mode-trigger" disabled={!state.writable}
                aria-haspopup="menu" aria-expanded={takeoverMenuOpen} aria-labelledby="judge-takeover-label judge-takeover-value"
                onClick={() => setMenu(takeoverMenuOpen ? null : 'takeover')}>
                <span id="judge-takeover-value">{t(`takeoverMode.${state.takeoverMode}`)}</span>
              </Button>}
              onSelect={id => {
                takeoverTrigger.current?.focus({ preventScroll: true });
                setMenu(null);
                const mode = TAKEOVER_MODES.find(value => value === id);
                if (mode !== undefined && mode !== state.takeoverMode) dispatchCardStore.setTakeoverMode(mode);
              }} />
            <p className="dsh-judge-desc dsh-judge-mode-desc" data-mode={state.takeoverMode}>{t(`takeoverMode.${state.takeoverMode}Desc`)}</p>
          </div>
        </div>
        {saveFeedback(state, 'takeoverMode', t, false)}
        {fixedMode && (
          <div className="dsh-judge-field-group" id="judge-fixed-model" tabIndex={-1}>
            <div className="dsh-judge-field-label">{t('fixedModel.title')}</div>
            <p className="dsh-judge-desc">{t('fixedModel.desc')}</p>
            {state.catalogStatus !== 'ready' ? (
              <div className="dsh-judge-feedback">
                <span className="dsh-judge-desc" role="status">
                  {t(state.catalogStatus === 'loading' ? 'rows.catalogLoading' : 'rows.catalogUnavailable')}
                </span>
                {state.catalogStatus === 'unavailable' && <Button size="sm" variant="outline"
                  onClick={() => void dispatchCardStore.loadModels()}>{t('rows.catalogRetry')}</Button>}
              </div>
            ) : state.models.length === 0 ? <p className="dsh-judge-desc">{t('rows.catalogEmpty')}</p>
              : <FixedModelPicker state={state} t={t} />}
            {saveFeedback(state, 'fixedRoute', t, false)}
          </div>
        )}
        {!fixedMode && <>
          <div className="dsh-judge-fields">
            <label className="dsh-judge-field-group" htmlFor="judge-service-address">
              <span className="dsh-judge-field-label">{t('judge.endpoint')}</span>
              <Input id="judge-service-address" aria-label={t('judge.endpoint')} className="dsh-judge-field" type="url" value={state.endpointUrl} disabled={!state.writable}
                onChange={event => dispatchCardStore.field('endpointUrl', event.target.value)} onBlur={commitJudge} />
              <span className="dsh-judge-desc">{t('judge.endpointDesc')}</span>
            </label>
            <label className="dsh-judge-field-group" htmlFor="judge-service-model">
              <span className="dsh-judge-field-label">{t('judge.model')}</span>
              <Input id="judge-service-model" aria-label={t('judge.model')} className="dsh-judge-field" value={state.judgeModel} disabled={!state.writable}
                onChange={event => dispatchCardStore.field('judgeModel', event.target.value)} onBlur={commitJudge} />
              <span className="dsh-judge-desc">{t('judge.modelDesc')}</span>
            </label>
            <label className="dsh-judge-field-group" htmlFor="judge-service-key">
              <span className="dsh-judge-field-label">{t('judge.key')}</span>
              <Input id="judge-service-key" aria-label={t('judge.key')} className="dsh-judge-field" type="password" autoComplete="new-password" value={state.key.text}
                placeholder={t(keyConfigured ? 'judge.keyPlaceholderSet' : 'judge.keyPlaceholder')}
                disabled={state.key.unavailable || !state.writable || !origin}
                onChange={event => dispatchCardStore.key(event.target.value)} onBlur={commitJudge}
                onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commitJudge(); } }} />
              <span className="dsh-judge-desc">{t(state.key.unavailable ? 'judge.keyUnavailable' : !origin ? 'key.endpointRequired' : state.key.originChanged && !keyConfigured ? 'judge.keyOriginChanged' : keyConfigured ? 'judge.keySet' : 'judge.keyUnset')}</span>
            </label>
          </div>
                    {insecureEndpoint && <span className="dsh-judge-note-bad">{t('judge.httpWarning')}</span>}
          {state.key.failed && <div className="dsh-judge-feedback">
            <span className="dsh-judge-note-bad" role="alert">{t('judge.keyFailed').replace('{error}', state.key.error || t('write.invalid'))}</span>
            <Button size="sm" variant="outline" disabled={!state.writable || state.writing !== ''} onClick={commitJudge}>{t('write.retry')}</Button>
          </div>}
          <div className="dsh-judge-feedback">
            <Button size="sm" variant="outline" disabled={probing || !origin || !state.judgeModel.trim() || state.writing !== ''}
              onClick={() => void runProbe()}>{t(probing ? 'judge.probing' : 'judge.probe')}</Button>
            {!probing && <span role="status" className={probe === null || probeStale ? 'dsh-judge-desc' : probe.result.ok ? 'dsh-judge-note-ok' : 'dsh-judge-note-bad'}>
              {probe === null ? t('judge.notTested') : probeStale ? t('judge.testStale') : probe.result.ok
                ? t('judge.probeOk').replace('{latency}', String(probe.result.latencyMs))
                : t('judge.probeFail').replace('{reason}', reasonText(probe.result.reason))}
              {probe && !probeStale && !probe.result.ok && probe.result.httpStatus !== undefined
                && t('judge.probeHttpStatus').replace('{status}', String(probe.result.httpStatus))}
              {probe && !probeStale && <> · <time dateTime={new Date(probe.at).toISOString()}>{new Date(probe.at).toLocaleTimeString()}</time></>}
            </span>}
          </div>
          {copied('judge')}
          {saveFeedback(state, 'judge', t)}
        </>}
      </section>

      {!fixedMode && <section className="dsh-judge-section" aria-labelledby="judge-rules-title">
        <div className="dsh-judge-head">
          <h3 className="dsh-judge-title" id="judge-rules-title" tabIndex={-1}>{t('rows.title')}</h3>
          <div className="dsh-judge-actions">
            <Button size="sm" variant="outline" disabled={!state.writable} onClick={() => dispatchCardStore.addRow()}>{t('rows.add')}</Button>
            <Button size="sm" variant="outline" disabled={!state.writable || state.rows.length === 0}
              onClick={() => dispatchCardStore.setAllRowsEnabled(true)}>{t('rows.enableAll')}</Button>
            <Button size="sm" variant="outline" disabled={!state.writable || state.rows.length === 0}
              onClick={() => dispatchCardStore.setAllRowsEnabled(false)}>{t('rows.disableAll')}</Button>
            {transfer('rows')}
          </div>
        </div>
        <p className="dsh-judge-desc">{t('rows.intro')}</p>
        {state.catalogStatus !== 'ready' ? (
          <div className="dsh-judge-feedback">
            <span className="dsh-judge-desc" role="status">{t(state.catalogStatus === 'loading' ? 'rows.catalogLoading' : 'rows.catalogUnavailable')}</span>
            {state.catalogStatus === 'unavailable' && <Button size="sm" variant="outline"
              onClick={() => void dispatchCardStore.loadModels()}>{t('rows.catalogRetry')}</Button>}
          </div>
        ) : state.models.length === 0 && <p className="dsh-judge-desc">{t('rows.catalogEmpty')}</p>}
        {state.rows.length === 0 ? <p className="dsh-judge-desc">{t('rows.empty')}</p> : <RulesList state={state} t={t} />}
        {copied('rows')}
        {saveFeedback(state, 'rows', t)}
      </section>}

      {!fixedMode && <section className="dsh-judge-section" aria-labelledby="judge-sample-title">
        <div className="dsh-judge-head"><h3 className="dsh-judge-title" id="judge-sample-title">{t('sample.title')}</h3></div>
        <div className="dsh-judge-sample-disclosure" id="judge-sample-disclosure">
          <p className="dsh-judge-desc">{origin === undefined ? t('sample.destinationMissing') : t('sample.destination').replace('{origin}', origin)}</p>
          {insecureEndpoint && <span className="dsh-judge-note-bad" role="alert">{t('judge.httpWarning')}</span>}
          <p className="dsh-judge-desc">{t('sample.desc')}</p>
        </div>
        <label className="dsh-judge-field-group" htmlFor="judge-sample-label">
          <span className="dsh-judge-field-label">{t('sample.label')}</span>
          <Input id="judge-sample-label" aria-label={t('sample.label')} className="dsh-judge-field" value={sample.label} maxLength={500}
            onChange={event => setSample({ ...sample, label: event.target.value })} />
        </label>
        <label className="dsh-judge-field-group" htmlFor="judge-sample-text">
          <span className="dsh-judge-field-label">{t('sample.task')}</span>
          <textarea id="judge-sample-text" className="dsh-judge-sample-text" value={sample.text} maxLength={10000}
            onChange={event => setSample({ ...sample, text: event.target.value })} />
        </label>
        <div className="dsh-judge-actions">
          <Button size="sm" variant="primary" aria-describedby="judge-sample-disclosure"
            disabled={sampling || !sample.text.trim() || !state.available || !origin || !state.judgeModel.trim()}
            onClick={() => void runSample()}>{t(sampling ? 'sample.running' : 'sample.send')}</Button>
          <Button size="sm" variant="outline" aria-haspopup="dialog" disabled={previewing || !state.available}
            onClick={event => { previewButton.current = event.currentTarget; void openPreview(); }}>{t('preview.open')}</Button>
        </div>
        {result && <div className="dsh-judge-sample-result" role="status">
          <strong>{t(result.ok ? 'sample.valid' : 'sample.failed')}</strong>
          {result.route && <span className="dsh-judge-desc">{[result.route.provider, result.route.model, result.route.reasoningEffort ?? t('rows.effortDefault')].join(' · ')}</span>}
          {result.typeId != null && <span className="dsh-judge-desc">{t('sample.matched').replace('{id}', String(result.typeId))}</span>}
          {!result.ok && <span className="dsh-judge-desc">{result.reason === 'write' ? t('write.invalid') : reasonText(result.reason)}</span>}
        </div>}
      </section>}
    </div>
  );

  return (
    <div className="dsh-judge-card">
      <SegmentedTabs items={[
        { value: 'design' as const, label: t('tab.design'), id: 'judge-tab-design', panelId: 'judge-panel-design' },
        { value: 'log' as const, label: t('tab.log'), id: 'judge-tab-log', panelId: 'judge-panel-log' },
      ]} value={tab} onChange={next => { void dispatchCardStore.flush(); setTab(next); }} label={t('tab.design')} />
      <div className="dsh-judge-panel" role="tabpanel" id={`judge-panel-${tab}`} aria-labelledby={`judge-tab-${tab}`}>
        {tab === 'design' ? settings : <>
          <LogPanel entries={state.log} recovered={state.logRecovered} loading={state.logLoading} loaded={state.logLoaded} failed={state.logFailed}
            t={t} onRefresh={() => void dispatchCardStore.refreshLog()} />
          <section className="dsh-judge-section" aria-labelledby="judge-log-settings-title">
            <h3 className="dsh-judge-title" id="judge-log-settings-title">{t('switch.logSettings')}</h3>
            <div className="dsh-judge-switch-row">
              <div><div className="dsh-judge-field-label">{t('switch.log.title')}</div><p className="dsh-judge-desc">{t('switch.log.desc')}</p></div>
              <Switch checked={state.committed.logEnabled} onChange={value => dispatchCardStore.toggle('logEnabled', value)}
                label={t('switch.log.title')} disabled={!state.writable || state.writing === 'logEnabled'} />
            </div>
            {saveFeedback(state, 'logEnabled', t, false)}
            <div className="dsh-judge-switch-row">
              <div><div className="dsh-judge-field-label">{t('switch.logDetails.title')}</div><p className="dsh-judge-desc">{t('switch.logDetails.desc')}</p></div>
              <Switch checked={state.committed.logEnabled && state.committed.logDetails} onChange={value => dispatchCardStore.toggle('logDetails', value)}
                label={t('switch.logDetails.title')} disabled={!state.writable || state.writing === 'logDetails' || !state.committed.logEnabled} />
            </div>
            {saveFeedback(state, 'logDetails', t, false)}
          </section>
        </>}
      </div>

      <Modal open={preview !== null} onClose={() => {
        setPreview(null);
        requestAnimationFrame(() => previewButton.current?.focus());
      }} title={t('preview.title')} closeLabel={t('preview.close')} className="dsh-judge-modal">
        {preview && <>
          <p className="dsh-judge-desc">{preview.origin === undefined ? '' : `${t('preview.destination').replace('{origin}', preview.origin)} `}
            {t(preview.sample ? 'preview.sample' : 'preview.desc')}</p>
          {preview.body === null ? <p className="dsh-judge-note-bad" role="alert">{t(preview.writeFailed ? 'write.invalid' : 'preview.failed')}</p> : (
            <div className="dsh-judge-prompt"><CodeBlock code={preview.body} copyLabel={t('preview.copy')} copiedLabel={t('preview.copied')} /></div>
          )}
        </>}
      </Modal>
      <Modal open={importSection !== null} onClose={closeImport} title={t(importSection === 'judge' ? 'judge.importTitle' : 'rows.importTitle')}
        closeLabel={t(importSection === 'judge' ? 'judge.importClose' : 'rows.importClose')}
        description={t(importDraft ? 'import.review' : importSection === 'judge' ? 'judge.importDesc' : 'rows.importDesc')} className="dsh-judge-modal"
        footer={<>
          <Button size="sm" variant="outline" onClick={importDraft ? () => setImportDraft(null) : closeImport}>{t(importDraft ? 'import.back' : 'judge.importCancel')}</Button>
          <Button size="sm" variant="primary" disabled={!state.writable || (importDraft !== null && changes.length === 0)}
            onClick={importDraft ? applyImport : reviewImport}>
            {t(importDraft?.section === 'rows' ? 'rows.importApply' : importDraft ? 'judge.importApply' : 'import.check')}
          </Button>
        </>}>
        {importDraft === null ? <textarea className="dsh-judge-paste" value={importText} data-modal-autofocus
          aria-label={t(importSection === 'judge' ? 'judge.importTitle' : 'rows.importTitle')}
          placeholder={t(importSection === 'judge' ? 'judge.importPlaceholder' : 'rows.importPlaceholder')} spellCheck={false}
          onChange={event => { setImportText(event.target.value); setImportError(''); }} />
          : <>
            {plan && plan.unlisted.length > 0 && <div className="dsh-judge-switch-row">
              <div><div className="dsh-judge-field-label">{t('import.keepUnlisted')}</div><p className="dsh-judge-desc">{t('import.keepUnlistedHint')}</p></div>
              <Switch checked={preserveUnlisted} label={t('import.keepUnlisted')} onChange={setPreserveUnlisted} />
            </div>}
            {changes.length ? <ul className="dsh-judge-import-changes">{changes.map((change, index) => <li key={index}>{change}</li>)}</ul>
              : <p className="dsh-judge-desc">{t('import.noChanges')}</p>}
          </>}
        {importError && <p className="dsh-judge-note-bad" role="alert">{importError}</p>}
      </Modal>
    </div>
  );
}

interface ClientContextLike {
  effect(factory: () => () => void, label?: string): void;
  slots?: {
    inject(name: string, register: () => unknown): () => void;
    register(options: Record<string, unknown>, component: unknown): () => void;
  };
  configForms: {
    get(namespace: string): any;
    whileServed(namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void): () => void;
  };
  locale?: any;
  remote?: { models?: ModelsRemoteLike; credentials?: CredentialsRemoteLike };
}

const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config';
const BUNDLE_CONFIG_KEY = PLUGIN_NAME;

interface PluginPageSlots {
  inject(name: string, callback: () => unknown): () => void;
}

function setupPluginPage(
  slots: PluginPageSlots | null | undefined,
  register: () => () => void,
): () => void {
  if (!slots || typeof slots.inject !== 'function') return () => {};
  return slots.inject(BUNDLE_CONFIG_SLOT, register);
}

export function setupSettingsUi(ctx: ClientContextLike): () => void {
  if (typeof window === 'undefined') return () => {};
  const t = ctx.locale?.bind?.(NS) ?? ((key: string) => key);
  try {
    dispatchCardStore.attach({
      form: ctx.configForms.get(SETTINGS_NAMESPACE),
      models: ctx.remote?.models ?? null,
      remote: createDispatchRemote(),
      credentials: ctx.remote?.credentials ?? null,
      t,
    });
  } catch (error) {
    console.warn('[dsh-subagent-judge-dispatch] 配置表单绑定失败：', error);
  }

  let disposePage: () => void = () => {};
  try {
    disposePage = ctx.configForms.whileServed([SETTINGS_NAMESPACE], () =>
      setupPluginPage(ctx.slots, () => (ctx.slots as NonNullable<ClientContextLike['slots']>).register({
        name: BUNDLE_CONFIG_SLOT, key: BUNDLE_CONFIG_KEY, locale: NS,
      }, JudgeDispatchPanel)));
  } catch (error) {
    console.warn('[dsh-subagent-judge-dispatch] 插件页配置注册失败：', error);
  }
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    disposePage();
    dispatchCardStore.detach();
  };
}
