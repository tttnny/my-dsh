import { useState, useSyncExternalStore } from 'react';
import { Button, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { JudgeDispatchLocaleKey } from '../locales.ts';
import {
  defaultPstackRoles, INHERIT_SEAT, PSTACK_ROLES, type PstackRoleId, type PstackRoleTable, type PstackSeat,
} from '../../pstack/roles.ts';
import { ModelRouteFields } from './RulesList.tsx';
import { pstackCardStore, type PstackPageState } from './pstack-store.ts';

type Translate = (key: JudgeDispatchLocaleKey) => string;

export const PSTACK_ROLES_CSS = `
.dsh-pstack-roles { display: grid; gap: 14px; }
.dsh-pstack-role { display: grid; gap: 10px; padding-top: 12px; border-top: 0.5px solid var(--dsw-alias-border-l3); }
.dsh-pstack-role-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.dsh-pstack-role-head h4 { margin: 0; font: var(--dsw-font-xs-strong-13); }
.dsh-pstack-role-head code { color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.dsh-pstack-seat { display: grid; gap: 8px; padding: 10px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-1); }
.dsh-pstack-seat-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dsh-pstack-seat-actions { display: flex; gap: 4px; }
.dsh-pstack-inherit-row { display: flex; align-items: center; gap: 8px; }
.dsh-pstack-issue { margin: 0; color: var(--dsw-alias-state-error-primary); font: var(--dsw-font-xxs-12); }
.dsh-pstack-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-pstack-feedback { font: var(--dsw-font-xxs-12); }
.dsh-pstack-catalog { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
`;

function issueOf(seat: PstackSeat, state: PstackPageState, t: Translate): string | undefined {
  if (seat.inherit) return undefined;
  if (seat.provider === '' || seat.model === '') return t('pstack.invalidModel');
  if (state.catalogStatus !== 'ready') return undefined;
  const option = state.models.find(item => item.provider === seat.provider && item.model === seat.model);
  if (option === undefined) return t('pstack.invalidModelUnavailable');
  if (seat.effort !== '' && !option.efforts.includes(seat.effort)) return t('pstack.invalidEffort');
  return undefined;
}

function issuesOf(roles: PstackRoleTable, state: PstackPageState, t: Translate): string[] {
  const issues: string[] = [];
  for (const role of PSTACK_ROLES) {
    const seats = roles[role.id];
    if (seats.length === 0) {
      issues.push(`${role.label}: ${t('pstack.invalidEmpty')}`);
      continue;
    }
    seats.forEach((seat, index) => {
      const issue = issueOf(seat, state, t);
      if (issue !== undefined) issues.push(`${role.label} / ${t('pstack.seat').replace('{n}', String(index + 1))}: ${issue}`);
    });
  }
  return issues;
}

export function PstackRolesPanel({ t }: { t: Translate }) {
  const state = useSyncExternalStore(
    listener => pstackCardStore.subscribe(listener),
    () => pstackCardStore.getState(),
  );
  const [resetArmed, setResetArmed] = useState(false);
  const editable = state.available && state.writable && !state.saving;
  const issues = issuesOf(state.draft, state, t);
  const canSave = editable && state.dirty && issues.length === 0;

  const edit = (next: PstackRoleTable) => {
    setResetArmed(false);
    pstackCardStore.updateDraft(next);
  };

  const update = (roleId: PstackRoleId, index: number, seat: PstackSeat) => {
    edit({
      ...state.draft,
      [roleId]: state.draft[roleId].map((item, at) => at === index ? seat : item),
    });
  };

  const addSeat = (roleId: PstackRoleId) => {
    edit({ ...state.draft, [roleId]: [...state.draft[roleId], { ...INHERIT_SEAT }] });
  };

  const removeSeat = (roleId: PstackRoleId, index: number) => {
    edit({
      ...state.draft,
      [roleId]: state.draft[roleId].filter((_, at) => at !== index),
    });
  };

  const moveSeat = (roleId: PstackRoleId, index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= state.draft[roleId].length) return;
    const seats = [...state.draft[roleId]];
    const [seat] = seats.splice(index, 1);
    if (seat !== undefined) seats.splice(target, 0, seat);
    edit({ ...state.draft, [roleId]: seats });
  };

  const save = async () => {
    setResetArmed(false);
    await pstackCardStore.save(state.draft);
  };

  const reset = async () => {
    if (!resetArmed) {
      setResetArmed(true);
      return;
    }
    setResetArmed(false);
    const defaults = defaultPstackRoles();
    pstackCardStore.updateDraft(defaults);
    await pstackCardStore.save(defaults);
  };

  return (
    <div className="dsh-pstack-roles">
      <div>
        <h3 className="dsh-judge-title">{t('pstack.title')}</h3>
        <p className="dsh-judge-desc">{t('pstack.desc')}</p>
      </div>
      {!state.available && (
        <p className={state.configStatus === 'loading' ? 'dsh-judge-desc' : 'dsh-judge-note-bad'} role={state.configStatus === 'loading' ? undefined : 'alert'}>
          {t(state.configStatus === 'loading' ? 'ready.loading' : 'pstack.configUnavailable')}
        </p>
      )}
      {state.available && !state.writable && <p className="dsh-judge-desc">{t('pstack.readOnly')}</p>}
      {state.available && state.catalogStatus === 'loading' && <p className="dsh-judge-desc">{t('pstack.catalogLoading')}</p>}
      {state.available && state.catalogStatus === 'unavailable' && (
        <div className="dsh-pstack-catalog">
          <p className="dsh-judge-note-bad" role="alert">{t('pstack.catalogUnavailable')}</p>
          <Button size="sm" variant="outline" onClick={() => void pstackCardStore.loadModels()}>{t('rows.catalogRetry')}</Button>
        </div>
      )}

      {state.available && PSTACK_ROLES.map(role => {
        const seats = state.draft[role.id];
        return (
          <section className="dsh-pstack-role" key={role.id} aria-labelledby={`pstack-role-${role.id}`}>
            <div className="dsh-pstack-role-head">
              <h4 id={`pstack-role-${role.id}`}>{role.label}</h4>
              <code>{role.id}</code>
            </div>
            {seats.length > 1 && <p className="dsh-judge-desc">{t('pstack.multiSeatHint')}</p>}
            {seats.map((seat, index) => {
              const issue = issueOf(seat, state, t);
              const seatLabel = t('pstack.seat').replace('{n}', String(index + 1));
              const selection = {
                provider: seat.provider,
                model: seat.model,
                effort: seat.effort,
                ...(seat.effort === '' ? { useDefaultEffort: true as const } : {}),
              };
              return (
                <div className="dsh-pstack-seat" key={`${role.id}-${index}`} role="group" aria-label={`${role.id} · ${seatLabel}`}>
                  <div className="dsh-pstack-seat-head">
                    <span className="dsh-judge-field-label">{seatLabel}</span>
                    <div className="dsh-pstack-seat-actions">
                      <Button size="sm" variant="outline" disabled={!editable || index === 0}
                        aria-label={`${t('pstack.moveUp')} ${role.id} ${seatLabel}`} onClick={() => moveSeat(role.id, index, -1)}>↑</Button>
                      <Button size="sm" variant="outline" disabled={!editable || index === seats.length - 1}
                        aria-label={`${t('pstack.moveDown')} ${role.id} ${seatLabel}`} onClick={() => moveSeat(role.id, index, 1)}>↓</Button>
                      <Button size="sm" variant="outline" disabled={!editable || seats.length <= 1}
                        aria-label={`${t('pstack.removeSeat')} ${role.id} ${seatLabel}`} onClick={() => removeSeat(role.id, index)}>×</Button>
                    </div>
                  </div>
                  <div className="dsh-pstack-inherit-row">
                    <Switch checked={seat.inherit} label={`${role.id} · ${seatLabel} · ${t('pstack.inherit')}`} disabled={!editable}
                      onChange={inherit => update(role.id, index, inherit ? { ...INHERIT_SEAT } : { ...INHERIT_SEAT, inherit: false })} />
                    <Button size="sm" variant="ghost" aria-label={`${role.id} · ${seatLabel} · ${t('pstack.inherit')}`} disabled={!editable}
                      onClick={() => update(role.id, index, seat.inherit ? { ...INHERIT_SEAT, inherit: false } : { ...INHERIT_SEAT })}>
                      {t('pstack.inherit')}
                    </Button>
                  </div>
                  {!seat.inherit && (
                    <ModelRouteFields
                      state={{ models: state.models, catalogStatus: state.catalogStatus, writable: editable }}
                      t={t}
                      selection={selection}
                      scope="rule"
                      position={index + 1}
                      onModel={(provider, model) => {
                        const option = state.models.find(item => item.provider === provider && item.model === model);
                        update(role.id, index, {
                          inherit: false,
                          provider,
                          model,
                          effort: option?.efforts.includes(seat.effort) ? seat.effort : '',
                        });
                      }}
                      onEffort={effort => update(role.id, index, { ...seat, effort: effort ?? '' })}
                      onCommit={() => {}}
                    />
                  )}
                  {issue !== undefined && <p className="dsh-pstack-issue">{issue}</p>}
                </div>
              );
            })}
            <div className="dsh-pstack-actions">
              <Button size="sm" variant="outline" disabled={!editable} onClick={() => addSeat(role.id)}>{t('pstack.addSeat')}</Button>
            </div>
          </section>
        );
      })}

      <div className="dsh-pstack-actions">
        <Button size="sm" variant="primary" disabled={!canSave} onClick={() => void save()}>{state.saving ? t('write.saving') : t('pstack.save')}</Button>
        <Button size="sm" variant="outline" disabled={!editable} onClick={() => void reset()}>
          {t(resetArmed ? 'pstack.resetConfirm' : 'pstack.reset')}
        </Button>
        {state.dirty && <span className="dsh-judge-desc">{t('pstack.unsaved')}</span>}
        {state.saved && !state.dirty && <span className="dsh-pstack-feedback" role="status">{t('pstack.saved')}</span>}
        {state.saveError !== '' && <span className="dsh-judge-note-bad" role="alert">{t('pstack.saveFailed')}</span>}
        {issues.length > 0 && <span className="dsh-pstack-issue">{t('pstack.issuesCount').replace('{n}', String(issues.length))}</span>}
      </div>
    </div>
  );
}
