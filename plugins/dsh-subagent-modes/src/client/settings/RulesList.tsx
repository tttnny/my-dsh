import { useId, useLayoutEffect, useRef, useState } from 'react';
import {
  Button, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, Input, Menu, Switch, type MenuEntry,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type { JudgeDispatchLocaleKey } from '../locales.ts';
import { DESCRIPTION_MAX_CHARS, numberTypeRows } from '../../server/judge-prompt.ts';
import {
  dispatchCardStore, readModelSelection, routeKey, rowHints, splitRouteKey,
  type ModelOption, type PageState, type TypeRowDraft,
} from './store.ts';

export const RULES_LIST_CSS = `
.dsh-judge-rules { display: grid; gap: 12px; min-width: 0; margin: 0; padding: 0; list-style: none; }
.dsh-judge-rule {
  display: grid;
  gap: 10px;
  min-width: 0;
  padding: 12px 0 0;
  border-top: 0.5px solid var(--dsw-alias-border-l3);
}
.dsh-judge-rule-heading { display: flex; align-items: flex-start; gap: 10px 16px; flex-wrap: wrap; }
.dsh-judge-rule-summary { display: grid; gap: 2px; flex: 1 1 15rem; min-width: 0; }
.dsh-judge-rule-number { font: var(--dsw-font-xxs-12); color: var(--dsw-alias-label-secondary); }
.dsh-judge-rule-description {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
  margin: 0;
  font: var(--dsw-font-xs-strong-13);
}
.dsh-judge-rule-description[data-missing] { color: var(--dsw-alias-state-warn-label); }
.dsh-judge-rule-actions, .dsh-judge-rule-order { display: flex; align-items: center; flex-wrap: nowrap; gap: 4px; }
.dsh-judge-rule-actions { gap: 8px; max-width: 100%; box-sizing: border-box; }
.dsh-judge-rule-order { flex: none; }
.dsh-judge-rule-order button { width: 28px; min-width: 28px; padding: 0; }
.dsh-judge-rule-issues { display: flex; flex-wrap: wrap; gap: 2px 12px; }
.dsh-judge-rule-issue { color: var(--dsw-alias-state-warn-label); font: var(--dsw-font-xxs-12); }
.dsh-judge-rule-issue-disabled { color: var(--dsw-alias-label-secondary); }
.dsh-judge-rule-editor {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 6rem;
  max-height: 40vh;
  field-sizing: content;
  resize: vertical;
  padding: 8px 10px;
  border: 0;
  box-shadow: var(--dsw-elevation-soft);
  border-radius: var(--dsw-radius-md);
  background: var(--dsw-alias-bg-layer-1);
  color: inherit;
  font: var(--dsw-font-xs-13);
}
.dsh-judge-rule-editor:focus-visible { outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: -2px; }
.dsh-judge-rule-count { color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.dsh-judge-rule-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: 8px; }
.dsh-judge-rule-fields[data-inherited] { grid-template-columns: minmax(0, 1fr); }
.dsh-judge-rule-field { display: grid; align-content: start; gap: 4px; min-width: 0; }
.dsh-judge-rule-field-label { color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.dsh-judge-rule-field > span.dsh-judge-rule-effort { box-sizing: border-box; width: 100%; min-width: 0; padding: 0 12px; border-color: var(--dsw-alias-border-l3); background: transparent; }
.dsh-judge-rule-field > span.dsh-judge-rule-effort:focus-within { border-color: var(--dsw-alias-state-business-primary); }
@media (pointer: coarse) { .dsh-judge-rule-editor { font: var(--dsw-font-m-16); } }
`;

type Translate = (key: JudgeDispatchLocaleKey) => string;
type Direction = 'up' | 'down';
const CLEAR_MODEL_SEARCH = 'clear-model-search';
const INHERIT_MODEL_ID = 'pstack:inherit-parent';

export function providerLabel(option: ModelOption, models: readonly ModelOption[]): string {
  const duplicate = models.some(item => item.provider !== option.provider && item.providerName === option.providerName);
  return duplicate ? `${option.providerName} (${option.provider})` : option.providerName;
}

export function modelLabel(option: ModelOption, models: readonly ModelOption[]): string {
  const duplicate = models.some(item => item.provider === option.provider && item.model !== option.model && item.label === option.label);
  return duplicate ? `${option.label} (${option.model})` : option.label;
}

function modelMenuItems(models: readonly ModelOption[], query: string): MenuEntry[] {
  const words = query.trim().toLowerCase().split(/\s+/);
  const groups = new Map<string, ModelOption[]>();
  for (const option of models) {
    const searchable = [option.label, option.model, option.providerName, option.provider].join(' ').toLowerCase();
    if (!words.every(word => searchable.includes(word))) continue;
    const group = groups.get(option.provider) ?? [];
    group.push(option);
    groups.set(option.provider, group);
  }
  return Array.from(groups, ([provider, options]): MenuEntry[] => [
    { type: 'label', id: `provider:${provider}`, text: providerLabel(options[0], models) },
    ...options.map(option => ({
      id: routeKey(provider, option.model),
      label: <span aria-label={`${modelLabel(option, models)} · ${providerLabel(option, models)}`}
        title={`${option.provider}/${option.model}`}>{modelLabel(option, models)}</span>,
    })),
  ]).flat();
}

type ModelSelectionDraft = Pick<TypeRowDraft, 'provider' | 'model' | 'effort' | 'useDefaultEffort'>;

function commitRows(): void {
  void dispatchCardStore.commit('rows');
}

export function ModelRouteFields({ state, t, selection, scope, position, onModel, onEffort, onCommit, inheritOption }: {
  state: Pick<PageState, 'models' | 'catalogStatus' | 'writable'>;
  t: Translate;
  selection: ModelSelectionDraft;
  scope: 'rule' | 'fixed' | 'pstack';
  position?: number;
  onModel: (provider: string, model: string) => void;
  onEffort: (effort: string | undefined) => void;
  onCommit?: () => void;
  inheritOption?: { active: boolean; label: string; onSelect: () => void };
}) {
  const [openMenu, setOpenMenu] = useState<'model' | 'effort' | null>(null);
  const [modelQuery, setModelQuery] = useState('');
  const { provider, model, effort, modelChosen, option, efforts } = readModelSelection(state, selection);
  const effortLabels = option?.effortLabels ?? {};
  const inherited = inheritOption?.active === true;
  const catalogReady = state.catalogStatus === 'ready';
  const selectableModels = catalogReady ? state.models : [];
  const modelLabelText = t(scope === 'fixed' ? 'fixedModel.model' : scope === 'pstack' ? 'pstack.model' : 'rows.colModel');
  const effortLabelText = t(scope === 'fixed' ? 'fixedModel.effort' : scope === 'pstack' ? 'pstack.effort' : 'rows.colEffort');
  const suffix = position === undefined ? '' : ` ${position}`;
  const routeText = option === undefined ? [model, provider].filter(Boolean).join(' · ')
    : [modelLabel(option, state.models), providerLabel(option, state.models)].join(' · ');
  const modelTitle = inherited ? inheritOption.label
    : model === '' ? t('rows.modelPlaceholder')
      : routeText;
  const modelText = inherited ? inheritOption.label
    : model === '' ? t('rows.modelPlaceholder')
      : option !== undefined && scope === 'pstack' ? modelLabel(option, state.models) : routeText;
  const effortText = selection.useDefaultEffort === true ? t('rows.effortDefault') : (effortLabels[effort] ?? effort);
  const selectedModel = inherited ? INHERIT_MODEL_ID : modelChosen ? routeKey(provider, model) : undefined;
  const selectedEffort = selection.useDefaultEffort ? 'default' : effort === '' ? 'unset' : `effort:${effort}`;
  const modelMenuOpen = state.writable && (selectableModels.length > 0 || inheritOption !== undefined) && openMenu === 'model';
  const effortMenuOpen = state.writable && catalogReady && efforts !== undefined && openMenu === 'effort';
  const modelItems: MenuEntry[] = [
    ...(inheritOption !== undefined && modelQuery.trim() === '' ? [
      { id: INHERIT_MODEL_ID, label: inheritOption.label },
      ...(selectableModels.length === 0 ? [] : [{ type: 'separator' as const, id: 'inherit-separator' }]),
    ] : []),
    ...modelMenuItems(selectableModels, modelQuery),
  ];

  return (
    <div className="dsh-judge-rule-fields" data-inherited={inherited ? '' : undefined}>
      <div className="dsh-judge-rule-field">
        <span className="dsh-judge-rule-field-label">{modelLabelText}</span>
        <Menu
          className="my-dsh-choice"
          open={modelMenuOpen}
          anchor={(
            <Button className="my-dsh-menu dsh-judge-rule-model" variant="outline" size="sm"
              disabled={!state.writable || (selectableModels.length === 0 && inheritOption === undefined)}
              title={modelTitle}
              aria-label={`${modelLabelText}${suffix} · ${modelTitle}`} aria-haspopup="menu" aria-expanded={modelMenuOpen}
              onClick={() => {
                setModelQuery('');
                setOpenMenu(modelMenuOpen ? null : 'model');
              }}>
              <span>{modelText}</span>
            </Button>
          )}
          items={modelMenuOpen ? modelItems : []}
          footer={modelQuery === '' || selectableModels.length === 0 ? undefined : [{ id: CLEAR_MODEL_SEARCH, label: t('rows.modelSearchClear') }]}
          selectedId={selectedModel}
          onSelect={(id) => {
            if (id === CLEAR_MODEL_SEARCH) {
              setModelQuery('');
              return;
            }
            setOpenMenu(null);
            if (id === INHERIT_MODEL_ID) {
              if (!inherited) inheritOption?.onSelect();
              onCommit?.();
              return;
            }
            if (id === selectedModel) return;
            const picked = splitRouteKey(id);
            onModel(picked.provider, picked.model);
            onCommit?.();
          }}
          onClose={() => setOpenMenu(null)}
          search={selectableModels.length === 0 ? undefined : {
            label: t('rows.modelSearch'), emptyMessage: t('rows.modelSearchEmpty'),
            value: modelQuery, onChange: setModelQuery, skipAutoFocusOnTouch: true,
          }}
          maxVisibleRows={8}
          minWidthFromAnchor
          portal
        />
      </div>
      {!inherited && <div className="dsh-judge-rule-field">
        <span className="dsh-judge-rule-field-label">{effortLabelText}</span>
        {efforts === undefined ? (
          <Input
            type="text"
            className="dsh-judge-rule-effort"
            value={selection.useDefaultEffort === true ? t('rows.useDefaultEffort') : effort}
            readOnly
            placeholder={t('rows.effortPlaceholder')}
            aria-label={`${effortLabelText}${suffix}`}
          />
        ) : (
          <Menu
            className="my-dsh-choice" minWidthFromAnchor
            open={effortMenuOpen}
            anchor={(
              <Button className="my-dsh-menu dsh-judge-rule-effort" variant="outline" size="sm" disabled={!state.writable || !catalogReady}
                aria-label={`${effortLabelText}${suffix} · ${effortText || t('rows.effortPlaceholder')}`}
                aria-haspopup="menu" aria-expanded={effortMenuOpen}
                onClick={() => setOpenMenu(effortMenuOpen ? null : 'effort')}>
                <span>{effortText || t('rows.effortPlaceholder')}</span>
              </Button>
            )}
            items={[
              { id: 'default', label: t('rows.useDefaultEffort') },
              ...efforts.map((value) => ({ id: `effort:${value}`, label: effortLabels[value] ?? value })),
            ]}
            selectedId={selectedEffort}
            onSelect={(id) => {
              setOpenMenu(null);
              if (id === selectedEffort) return;
              onEffort(id === 'default' ? undefined : id.slice('effort:'.length));
              onCommit?.();
            }}
            onClose={() => setOpenMenu(null)}
            autoFocus
            portal
          />
        )}
      </div>}
    </div>
  );
}

export function FixedModelPicker({ state, t }: { state: PageState; t: Translate }) {
  const { modelChosen, effortChosen, problem } = readModelSelection(state, state.fixedRoute);
  return (
    <div className="dsh-judge-fixed-model">
      <ModelRouteFields
        state={state}
        t={t}
        selection={state.fixedRoute}
        scope="fixed"
        onModel={(provider, model) => dispatchCardStore.chooseFixedModel(provider, model)}
        onEffort={(effort) => dispatchCardStore.chooseFixedEffort(effort)}
        onCommit={() => void dispatchCardStore.commit('fixedRoute')}
      />
      {!modelChosen && <p className="dsh-judge-desc">{t('fixedModel.none')}</p>}
      {modelChosen && !effortChosen && <p className="dsh-judge-desc">{t('rows.hintNoEffort')}</p>}
      {problem === 'model-unavailable' && <p className="dsh-judge-note-bad">{t('rows.hintModelUnavailable')}</p>}
    </div>
  );
}

function RuleRow({ draft, index, number, state, t, onMove }: {
  draft: TypeRowDraft;
  index: number;
  number: number;
  state: PageState;
  t: Translate;
  onMove: (direction: Direction, button: HTMLButtonElement) => void;
}) {
  const [editingDescription, setEditingDescription] = useState(false);
  const editorId = useId();
  const editor = useRef<HTMLTextAreaElement>(null);
  const description = draft.description.trim();
  const hints = rowHints(state.rows, index, t, state);

  useLayoutEffect(() => {
    if (editingDescription) editor.current?.focus();
  }, [editingDescription]);

  const position = index + 1;
  const editLabel = t(editingDescription ? 'rows.closeDescription' : 'rows.editDescription');

  return (
    <li className="dsh-judge-rule">
      <div className="dsh-judge-rule-heading">
        <div className="dsh-judge-rule-summary">
          {number > 0 && <span className="dsh-judge-rule-number">{t('rows.typeNumber').replace('{id}', String(number))}</span>}
          <p className="dsh-judge-rule-description" data-missing={description === '' ? '' : undefined}>
            {description || t('rows.hintNoDescription')}
          </p>
          {(hints.length > 0 || !draft.enabled) && (
            <div className="dsh-judge-rule-issues">
              {!draft.enabled && <span className="dsh-judge-rule-issue dsh-judge-rule-issue-disabled">{t('rows.disabled')}</span>}
              {hints.map((hint) => <span key={hint} className="dsh-judge-rule-issue">{hint}</span>)}
            </div>
          )}
        </div>
        <div className="dsh-judge-rule-actions">
          <Switch checked={draft.enabled} onChange={(next) => dispatchCardStore.toggleRow(index, next)}
            label={`${t('rows.enabled')} ${position}`} disabled={!state.writable} />
          <Button
            size="sm"
            className="my-dsh-fold"
            aria-label={`${editLabel} ${position}`}
            aria-expanded={editingDescription}
            aria-controls={editingDescription ? editorId : undefined}
            onClick={() => {
              if (editingDescription) commitRows();
              setEditingDescription(!editingDescription);
            }}
          >{editLabel}</Button>
          <Button
            size="sm"
            disabled={!state.writable}
            aria-label={`${t('rows.duplicate')} ${position}`}
            onClick={() => dispatchCardStore.duplicateRow(index)}
          >{t('rows.duplicate')}</Button>
          <div className="dsh-judge-rule-order">
            <Button variant="ghost" size="sm" data-direction="up" disabled={!state.writable || index === 0}
              title={`${t('rows.moveUp')} ${position}`}
              aria-label={`${t('rows.moveUp')} ${position}`} onClick={(event) => onMove('up', event.currentTarget)}>
              <IconChevronUpOutlineRegular size={14} />
            </Button>
            <Button variant="ghost" size="sm" data-direction="down" disabled={!state.writable || index === state.rows.length - 1}
              title={`${t('rows.moveDown')} ${position}`}
              aria-label={`${t('rows.moveDown')} ${position}`} onClick={(event) => onMove('down', event.currentTarget)}>
              <IconChevronDownOutlineRegular size={14} />
            </Button>
          </div>
          <Button size="sm" disabled={!state.writable} aria-label={`${t('rows.remove')} ${position}`}
            onClick={() => dispatchCardStore.removeRow(index)}>{t('rows.remove')}</Button>
        </div>
      </div>

      {editingDescription && (
        <>
          <textarea
            id={editorId}
            ref={editor}
            className="dsh-judge-rule-editor"
            rows={4}
            maxLength={DESCRIPTION_MAX_CHARS}
            readOnly={!state.writable}
            value={draft.description}
            placeholder={t('rows.descriptionPlaceholder')}
            aria-label={`${t('rows.colDescription')} ${position}`}
            onChange={(event) => dispatchCardStore.describeRow(index, event.target.value)}
            onBlur={commitRows}
          />
          <span className="dsh-judge-rule-count">{t('rows.descriptionCount')
            .replace('{count}', String(Array.from(draft.description).length))
            .replace('{max}', String(DESCRIPTION_MAX_CHARS))}</span>
        </>
      )}

      <ModelRouteFields
        state={state}
        t={t}
        selection={draft}
        scope="rule"
        position={position}
        onModel={(provider, model) => {
          dispatchCardStore.chooseModel(index, provider, model);
        }}
        onEffort={(effort) => {
          dispatchCardStore.chooseEffort(index, effort);
        }}
        onCommit={commitRows}
      />
    </li>
  );
}

export function RulesList({ state, t }: { state: PageState; t: Translate }) {
  const [rowKeys, setRowKeys] = useState(() => ({
    rows: state.rows,
    keys: state.rows.map((row, index) => row.stableId ? `saved-${row.stableId}` : `draft-0-${index}`),
    generation: 0,
  }));
  let keys = rowKeys.keys;
  if (rowKeys.rows !== state.rows) {
    const previousById = new Map(rowKeys.rows.flatMap((row, index) => row.stableId ? [[row.stableId, keys[index]] as const] : []));
    const generation = rowKeys.generation + Number(rowKeys.rows.some((row) => !row.stableId) && state.rows.every((row) => row.stableId));
    keys = state.rows.map((row, index) => {
      if (!row.stableId) return `draft-${generation}-${index}`;
      const previousKey = previousById.get(row.stableId);
      if (previousKey !== undefined) return previousKey;
      const prior = rowKeys.rows[index];
      if (prior && !prior.stableId && prior.description === row.description && prior.provider === row.provider
        && prior.model === row.model && prior.effort === row.effort && prior.useDefaultEffort === row.useDefaultEffort
        && prior.enabled === row.enabled) return rowKeys.keys[index];
      return `saved-${row.stableId}`;
    });
    setRowKeys({ rows: state.rows, keys, generation });
  }

  const list = useRef<HTMLOListElement>(null);
  const pendingFocus = useRef<{ index: number; direction: Direction } | null>(null);
  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (target === null) return;
    pendingFocus.current = null;
    const row = list.current?.children.item(target.index);
    const button = row?.querySelector<HTMLButtonElement>(`[data-direction="${target.direction}"]:enabled`)
      ?? row?.querySelector<HTMLButtonElement>('[data-direction]:enabled');
    button?.focus();
  }, [state.rows]);

  if (state.rows.length === 0) return null;

  return (
    <ol ref={list} className="dsh-judge-rules" role="list" aria-label={t('rows.title')}>
      {numberTypeRows(state.rows).map((draft, index) => (
        <RuleRow
          key={keys[index]}
          draft={draft}
          index={index}
          number={draft.id}
          state={state}
          t={t}
          onMove={(direction, button) => {
            const to = index + (direction === 'up' ? -1 : 1);
            if (button === button.ownerDocument.activeElement) pendingFocus.current = { index: to, direction };
            dispatchCardStore.moveRow(index, to);
          }}
        />
      ))}
    </ol>
  );
}
