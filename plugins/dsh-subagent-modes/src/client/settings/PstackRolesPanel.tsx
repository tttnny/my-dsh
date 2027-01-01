import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Button, IconChevronDownOutlineRegular, IconChevronUpOutlineRegular, IconPlusOutlineRegular, IconTrashOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives';
import type { JudgeDispatchLocaleKey } from '../locales.ts';
import {
  defaultPstackRoles, INHERIT_SEAT, PSTACK_ROLES, type PstackRoleDefinition, type PstackRoleId, type PstackRoleTable, type PstackSeat,
} from '../../pstack/roles.ts';
import { ModelRouteFields, modelLabel, providerLabel } from './RulesList.tsx';
import { dispatchCardStore, pstackPageState, pstackSeatSaved, type PstackPageState } from './store.ts';

type Translate = (key: JudgeDispatchLocaleKey) => string;

export const PSTACK_ROLES_CSS = `
.dsh-pstack-roles { display: grid; gap: 16px; min-width: 0; }
.dsh-pstack-intro { display: grid; gap: 10px; padding: 16px; border: 0.5px solid var(--dsw-alias-settings-card-stroke); border-radius: var(--dsw-radius-xl); background: var(--dsw-alias-settings-card-fill); }
.dsh-pstack-intro-title { display: grid; gap: 4px; min-width: 0; }
.dsh-pstack-summary { margin: 0; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xs-13); overflow-wrap: anywhere; }
.dsh-pstack-help { display: grid; gap: 3px; }
.dsh-pstack-help p { margin: 0; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); overflow-wrap: anywhere; }
.dsh-pstack-toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-pstack-group { display: grid; gap: 10px; min-width: 0; }
.dsh-pstack-group-head { display: grid; gap: 2px; }
.dsh-pstack-group-head h4 { margin: 0; font: var(--dsw-font-s-strong-14); }
.dsh-pstack-group-head p { margin: 0; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); overflow-wrap: anywhere; }
.dsh-pstack-role { display: grid; gap: 8px; min-width: 0; padding: 12px 14px; border: 0.5px solid var(--dsw-alias-border-l3); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-1); }
.dsh-pstack-role-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px 16px; flex-wrap: wrap; }
.dsh-pstack-role-heading { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; min-width: 0; }
.dsh-pstack-role-heading h5 { margin: 0; font: var(--dsw-font-xs-strong-13); }
.dsh-pstack-role-heading code { color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); }
.dsh-pstack-role-side { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.dsh-pstack-role-summary { color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); overflow-wrap: anywhere; }
.dsh-pstack-role-toggle { flex: none; }
.dsh-pstack-role-desc { margin: 0; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); overflow-wrap: anywhere; }
.dsh-pstack-role-issue { margin: 0; color: var(--dsw-alias-state-error-primary); font: var(--dsw-font-xxs-12); }
.dsh-pstack-role-body { display: grid; gap: 10px; padding-top: 10px; border-top: 0.5px solid var(--dsw-alias-border-l3); }
.dsh-pstack-seat { display: grid; gap: 10px; min-width: 0; padding: 12px; border-radius: var(--dsw-radius-md); background: var(--dsw-alias-bg-layer-2); }
.dsh-pstack-seat-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.dsh-pstack-seat-title { font: var(--dsw-font-xs-strong-13); }
.dsh-pstack-seat-actions { display: flex; align-items: center; gap: 4px; flex: none; }
.dsh-pstack-seat-actions button { width: 28px; min-width: 28px; padding: 0; }
.dsh-pstack-seat-hint { margin: 0; color: var(--dsw-alias-label-secondary); font: var(--dsw-font-xxs-12); overflow-wrap: anywhere; }
.dsh-pstack-issue { margin: 0; color: var(--dsw-alias-state-error-primary); font: var(--dsw-font-xxs-12); overflow-wrap: anywhere; }
.dsh-pstack-add-seat { display: flex; justify-content: flex-start; }
.dsh-pstack-feedback { color: var(--dsw-alias-state-success-primary); font: var(--dsw-font-xxs-12); }
.dsh-pstack-catalog { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.dsh-pstack-savebar { position: sticky; bottom: 12px; z-index: 1; display: flex; align-items: center; justify-content: space-between; gap: 10px 16px; flex-wrap: wrap; padding: 12px 14px; border: 0.5px solid var(--dsw-alias-settings-card-stroke); border-radius: var(--dsw-radius-xl); background: var(--dsw-alias-settings-card-fill); }
.dsh-pstack-savebar-status { min-width: 0; }
.dsh-pstack-savebar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-inline-start: auto; }
`;

const ROLE_GROUPS: readonly { id: string; roles: readonly PstackRoleId[] }[] = [
  { id: 'build', roles: ['feature-refactoring', 'bug-fix', 'perf-issue', 'hillclimb'] },
  { id: 'review', roles: ['judgment-prose', 'arena-cross-judge-pool', 'interrogate-reviewers'] },
  { id: 'parallel', roles: ['arena-runners', 'swarm-workers'] },
];

function roleName(roleId: PstackRoleId, t: Translate): string {
  return t(`pstack.role.${roleId}.name` as JudgeDispatchLocaleKey);
}

function roleDescription(roleId: PstackRoleId, t: Translate): string {
  return t(`pstack.role.${roleId}.desc` as JudgeDispatchLocaleKey);
}

function seatSummary(seat: PstackSeat, state: PstackPageState, t: Translate): string {
  if (seat.inherit) return t('pstack.inherit');
  const option = state.models.find(item => item.provider === seat.provider && item.model === seat.model);
  const route = option === undefined
    ? [seat.model, seat.provider].filter(Boolean).join(' · ') || t('rows.modelPlaceholder')
    : [modelLabel(option, state.models), providerLabel(option, state.models)].join(' · ');
  const effort = seat.effort === '' ? t('rows.effortDefault') : (option?.effortLabels[seat.effort] ?? seat.effort);
  return `${route} · ${effort}`;
}

function roleSummary(seats: readonly PstackSeat[], state: PstackPageState, t: Translate): string {
  if (seats.length === 0) return t('pstack.invalidEmpty');
  if (seats.length === 1) return seatSummary(seats[0]!, state, t);
  const routed = seats.filter(seat => !seat.inherit).length;
  return routed === 0
    ? t('pstack.seatCountAllInherit').replace('{n}', String(seats.length))
    : t('pstack.seatCountMixed').replace('{n}', String(seats.length)).replace('{routed}', String(routed));
}

function issueOf(seat: PstackSeat, state: PstackPageState, t: Translate): string | undefined {
  if (seat.inherit) return undefined;
  if (seat.provider === '' || seat.model === '') return t('pstack.invalidModel');
  if (state.catalogStatus !== 'ready') return undefined;
  const option = state.models.find(item => item.provider === seat.provider && item.model === seat.model);
  if (option === undefined) return t('pstack.invalidModelUnavailable');
  if (seat.effort !== '' && !option.efforts.includes(seat.effort)) return t('pstack.invalidEffort');
  return undefined;
}

function roleIssuesOf(role: PstackRoleDefinition, seats: readonly PstackSeat[], state: PstackPageState, t: Translate): string[] {
  if (seats.length === 0) return [`${role.label}: ${t('pstack.invalidEmpty')}`];
  return seats.flatMap((seat, index) => {
    const issue = issueOf(seat, state, t);
    return issue === undefined ? [] : [`${role.label} / ${t('pstack.seat').replace('{n}', String(index + 1))}: ${issue}`];
  });
}

function issuesOf(roles: PstackRoleTable, state: PstackPageState, t: Translate): string[] {
  return PSTACK_ROLES.flatMap(role => roleIssuesOf(role, roles[role.id], state, t));
}

function catalogBlockedOf(roles: PstackRoleTable, state: PstackPageState): boolean {
  if (state.catalogStatus === 'ready') return false;
  return PSTACK_ROLES.some(role => roles[role.id].some(seat => !seat.inherit
    && seat.provider !== '' && seat.model !== '' && !pstackSeatSaved(seat, state.roles)));
}

export function PstackRolesPanel({ t }: { t: Translate }) {
  const page = useSyncExternalStore(
    listener => dispatchCardStore.subscribe(listener),
    () => dispatchCardStore.getState(),
  );
  const state = pstackPageState(page);
  const [resetArmed, setResetArmed] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const savedBefore = useRef(state.saved);
  const [expanded, setExpanded] = useState<Set<PstackRoleId>>(() => new Set());
  const editable = state.available && state.writable && !state.saving;
  const issues = issuesOf(state.draft, state, t);
  const catalogBlocked = catalogBlockedOf(state.draft, state);
  const canSave = editable && state.dirty && issues.length === 0 && !catalogBlocked;
  const allSeats = PSTACK_ROLES.flatMap(role => state.draft[role.id]);
  const routedSeats = allSeats.filter(seat => !seat.inherit).length;
  const allExpanded = PSTACK_ROLES.every(role => expanded.has(role.id));

  useEffect(() => {
    if (!resetArmed) return;
    const timer = setTimeout(() => setResetArmed(false), 5000);
    return () => clearTimeout(timer);
  }, [resetArmed]);

  useEffect(() => {
    const justSaved = state.saved && !savedBefore.current;
    savedBefore.current = state.saved;
    if (state.dirty) {
      setSavedNotice(false);
      return;
    }
    if (!justSaved) return;
    setSavedNotice(true);
    const timer = setTimeout(() => setSavedNotice(false), 2500);
    return () => clearTimeout(timer);
  }, [state.saved, state.dirty]);

  const edit = (next: PstackRoleTable) => {
    setResetArmed(false);
    dispatchCardStore.updatePstackDraft(next);
  };

  const setSeats = (roleId: PstackRoleId, seats: PstackSeat[]) => {
    edit({ ...state.draft, [roleId]: seats });
  };

  const update = (roleId: PstackRoleId, index: number, seat: PstackSeat) => {
    setSeats(roleId, state.draft[roleId].map((item, at) => at === index ? seat : item));
  };

  const addSeat = (roleId: PstackRoleId) => {
    setSeats(roleId, [...state.draft[roleId], { ...INHERIT_SEAT }]);
  };

  const removeSeat = (roleId: PstackRoleId, index: number) => {
    setSeats(roleId, state.draft[roleId].filter((_, at) => at !== index));
  };

  const moveSeat = (roleId: PstackRoleId, index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= state.draft[roleId].length) return;
    const seats = [...state.draft[roleId]];
    const [seat] = seats.splice(index, 1);
    if (seat !== undefined) seats.splice(target, 0, seat);
    setSeats(roleId, seats);
  };

  const toggleRole = (roleId: PstackRoleId) => {
    setResetArmed(false);
    setExpanded(current => {
      const next = new Set(current);
      if (next.has(roleId)) next.delete(roleId);
      else next.add(roleId);
      return next;
    });
  };

  const toggleAll = () => {
    setResetArmed(false);
    setExpanded(allExpanded ? new Set() : new Set(PSTACK_ROLES.map(role => role.id)));
  };

  const save = async () => {
    setResetArmed(false);
    await dispatchCardStore.savePstack(state.draft);
  };

  const reset = async () => {
    if (!resetArmed) {
      setResetArmed(true);
      return;
    }
    setResetArmed(false);
    const defaults = defaultPstackRoles();
    dispatchCardStore.updatePstackDraft(defaults);
    await dispatchCardStore.savePstack(defaults);
  };

  return (
    <div className="dsh-pstack-roles">
      <section className="dsh-pstack-intro" aria-labelledby="pstack-title">
        <div className="dsh-pstack-intro-title">
          <h3 id="pstack-title" className="dsh-judge-title">{t('pstack.title')}</h3>
          <p className="dsh-judge-desc">{t('pstack.desc')}</p>
        </div>
        <p className="dsh-pstack-summary">{t('pstack.summary')
          .replace('{seats}', String(allSeats.length))
          .replace('{routed}', String(routedSeats))
          .replace('{inherited}', String(allSeats.length - routedSeats))}</p>
        <div className="dsh-pstack-help">
          <p>{t('pstack.howTo')}</p>
          <p>{t('pstack.saveHint')}</p>
        </div>
        <div className="dsh-pstack-toolbar">
          <Button size="sm" variant="outline" onClick={toggleAll}>{t(allExpanded ? 'pstack.collapseAll' : 'pstack.expandAll')}</Button>
          <Button size="sm" variant="outline" disabled={!editable} onClick={() => void reset()}>
            {t(resetArmed ? 'pstack.resetConfirm' : 'pstack.reset')}
          </Button>
        </div>
      </section>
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
          <Button size="sm" variant="outline" onClick={() => void dispatchCardStore.loadModels()}>{t('rows.catalogRetry')}</Button>
        </div>
      )}

      {state.available && ROLE_GROUPS.map(group => (
        <section className="dsh-pstack-group" key={group.id} aria-labelledby={`pstack-group-${group.id}`}>
          <div className="dsh-pstack-group-head">
            <h4 id={`pstack-group-${group.id}`}>{t(`pstack.group.${group.id}` as JudgeDispatchLocaleKey)}</h4>
            <p>{t(`pstack.group.${group.id}.desc` as JudgeDispatchLocaleKey)}</p>
          </div>
          {group.roles.map(roleId => {
            const role = PSTACK_ROLES.find(item => item.id === roleId);
            if (role === undefined) return null;
            const seats = state.draft[roleId];
            const open = expanded.has(roleId);
            const roleIssues = roleIssuesOf(role, seats, state, t);
            const bodyId = `pstack-role-body-${roleId}`;
            return (
              <section className="dsh-pstack-role" key={roleId} aria-labelledby={`pstack-role-${roleId}`}>
                <div className="dsh-pstack-role-head">
                  <div className="dsh-pstack-role-heading">
                    <h5 id={`pstack-role-${roleId}`}>{roleName(roleId, t)}</h5>
                    <code>{roleId}</code>
                  </div>
                  <div className="dsh-pstack-role-side">
                    {!open && <span className="dsh-pstack-role-summary">{roleSummary(seats, state, t)}</span>}
                    {!open && roleIssues.length > 0 && (
                      <span className="dsh-pstack-role-issue">{t('pstack.roleIssueCount').replace('{n}', String(roleIssues.length))}</span>
                    )}
                    <div className="dsh-pstack-role-toggle">
                      <Button size="sm" className="my-dsh-fold" aria-expanded={open} aria-controls={open ? bodyId : undefined}
                        onClick={() => toggleRole(roleId)}>{t(open ? 'pstack.collapse' : roleIssues.length > 0 ? 'pstack.reviewIssues' : 'pstack.edit')}</Button>
                    </div>
                  </div>
                </div>
                <p className="dsh-pstack-role-desc">{roleDescription(roleId, t)}</p>
                {open && (
                  <div className="dsh-pstack-role-body" id={bodyId}>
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
                        <div className="dsh-pstack-seat" key={`${roleId}-${index}`} role="group" aria-label={`${roleName(roleId, t)} · ${seatLabel}`}>
                          <div className="dsh-pstack-seat-head">
                            <span className="dsh-pstack-seat-title">{seatLabel}</span>
                            {seats.length > 1 && (
                              <div className="dsh-pstack-seat-actions">
                                <Button variant="ghost" size="sm" disabled={!editable || index === 0}
                                  title={`${t('pstack.moveUp')} ${seatLabel}`} aria-label={`${t('pstack.moveUp')} ${roleId} ${seatLabel}`}
                                  onClick={() => moveSeat(roleId, index, -1)}><IconChevronUpOutlineRegular size={14} /></Button>
                                <Button variant="ghost" size="sm" disabled={!editable || index === seats.length - 1}
                                  title={`${t('pstack.moveDown')} ${seatLabel}`} aria-label={`${t('pstack.moveDown')} ${roleId} ${seatLabel}`}
                                  onClick={() => moveSeat(roleId, index, 1)}><IconChevronDownOutlineRegular size={14} /></Button>
                                <Button variant="ghost" size="sm" disabled={!editable}
                                  title={`${t('pstack.removeSeat')} ${seatLabel}`} aria-label={`${t('pstack.removeSeat')} ${roleId} ${seatLabel}`}
                                  onClick={() => removeSeat(roleId, index)}><IconTrashOutlineRegular size={14} /></Button>
                              </div>
                            )}
                          </div>
                          <ModelRouteFields
                            state={{ models: state.models, catalogStatus: state.catalogStatus, writable: editable }}
                            t={t}
                            selection={selection}
                            scope="pstack"
                            inheritOption={{
                              active: seat.inherit,
                              label: t('pstack.inherit'),
                              onSelect: () => update(roleId, index, { ...INHERIT_SEAT }),
                            }}
                            onModel={(provider, model) => {
                              const option = state.models.find(item => item.provider === provider && item.model === model);
                              update(roleId, index, {
                                inherit: false,
                                provider,
                                model,
                                effort: option?.efforts.includes(seat.effort) ? seat.effort : '',
                              });
                            }}
                            onEffort={effort => update(roleId, index, { ...seat, effort: effort ?? '' })}
                          />
                          {seat.inherit && <p className="dsh-pstack-seat-hint">{t('pstack.inheritHint')}</p>}
                          {issue !== undefined && <p className="dsh-pstack-issue">{issue}</p>}
                        </div>
                      );
                    })}
                    <div className="dsh-pstack-add-seat">
                      <Button size="sm" variant="outline" disabled={!editable} icon={<IconPlusOutlineRegular size={14} />}
                        onClick={() => addSeat(roleId)}>{t('pstack.addSeat')}</Button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </section>
      ))}

      {(state.dirty || state.saving || state.saveError !== '' || savedNotice) && (
        <div className="dsh-pstack-savebar">
          <div className="dsh-pstack-savebar-status" aria-live="polite">
            {state.saving
              ? <span className="dsh-judge-desc" role="status">{t('write.saving')}</span>
              : state.saveError !== ''
                ? <span className="dsh-judge-note-bad" role="alert">{t(state.saveError === 'invalid' ? 'pstack.saveInvalid' : 'pstack.saveFailed')}</span>
                : state.dirty
                  ? issues.length > 0
                    ? <span className="dsh-pstack-issue">{t('pstack.issuesCount').replace('{n}', String(issues.length))}</span>
                    : catalogBlocked
                      ? <span className="dsh-pstack-issue">{t('pstack.catalogSaveBlocked')}</span>
                      : <span className="dsh-judge-desc">{t('pstack.unsaved')}</span>
                  : savedNotice
                    ? <span className="dsh-pstack-feedback" role="status">{t('pstack.saved')}</span>
                    : null}
          </div>
          {(state.dirty || state.saving || state.saveError !== '') && (
            <div className="dsh-pstack-savebar-actions">
              <Button size="sm" variant="primary" disabled={!canSave} onClick={() => void save()}>
                {state.saving ? t('write.saving') : t('pstack.save')}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
