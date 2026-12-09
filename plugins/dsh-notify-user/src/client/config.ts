import type { ConfigForm as HostConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';
import {
  CARD_PLACEMENTS,
  DEFAULT_BODY_EXPANDED_BY_DEFAULT,
  DEFAULT_CARD_PLACEMENT,
  DEFAULT_COLLAPSIBLE,
  DEFAULT_ENABLED,
  DEFAULT_NUDGE_AFTER,
  DEFAULT_RESET_ON_PROSE,
  DEFAULT_SHOW_TIME,
  DEFAULT_SUMMARY_ONLY,
  DEFAULT_SUMMARY_RENDER,
  LEGACY_SUMMARY_RENDERS,
  MAX_NUDGE_AFTER,
  SUMMARY_RENDERS,
  type CardPlacement,
  type SessionOverrides,
  type SummaryRender,
} from '../shared/config.js';

export {
  CARD_PLACEMENTS,
  DEFAULT_BODY_EXPANDED_BY_DEFAULT,
  DEFAULT_CARD_PLACEMENT,
  DEFAULT_COLLAPSIBLE,
  DEFAULT_ENABLED,
  DEFAULT_NUDGE_AFTER,
  DEFAULT_RESET_ON_PROSE,
  DEFAULT_SHOW_TIME,
  DEFAULT_SUMMARY_ONLY,
  DEFAULT_SUMMARY_RENDER,
  LEGACY_SUMMARY_RENDERS,
  MAX_NUDGE_AFTER,
  SETTINGS_NAMESPACE,
  SUMMARY_RENDERS,
  enabledFor,
} from '../shared/config.js';

export type { CardPlacement, SessionOverrides, SummaryRender } from '../shared/config.js';

export const BUNDLE_NAME = '@lynn123411/dsh-notify-user';

export const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config';

export const MODEL_OPTIONS_SLOT = 'conversation.input.model.options';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type ConfigForm = Pick<HostConfigForm<unknown>, 'getSnapshot' | 'subscribe' | 'set' | 'mutate'>;

type ConfigSnapshot = ReturnType<ConfigForm['getSnapshot']>;

const writeQueues = new WeakMap<ConfigForm, Promise<boolean>>();

export function enqueueConfigWrite(form: ConfigForm, operation: () => Promise<boolean>): Promise<boolean> {
  const task = (writeQueues.get(form) ?? Promise.resolve()).then(operation);
  writeQueues.set(form, task.catch(() => false));
  return task;
}

function sessionOverride(section: unknown, sessionId: string): unknown {
  const overrides = isRecord(section) ? section['sessionOverrides'] : undefined;
  return isRecord(overrides) && Object.hasOwn(overrides, sessionId) ? overrides[sessionId] : undefined;
}

function mutateSessionEnabled(
  form: ConfigForm,
  snapshot: ConfigSnapshot,
  sessionId: string,
  enabled: boolean,
): Promise<boolean> {
  const config = decodeConfig(snapshot.value);
  const inherited = sessionOverride(snapshot.base, sessionId);
  const path = ['sessionOverrides', sessionId];
  const op = enabled === (typeof inherited === 'boolean' ? inherited : config.defaultEnabled)
    ? { op: 'unset' as const, path }
    : { op: 'set' as const, path, value: enabled };
  return form.mutate([op], snapshot.revision);
}

export function writeSessionEnabled(form: ConfigForm, sessionId: string, enabled: boolean): Promise<boolean> {
  return enqueueConfigWrite(form, async () => {
    const snapshot = form.getSnapshot();
    if (snapshot.status !== 'ready') return false;
    if (await mutateSessionEnabled(form, snapshot, sessionId, enabled)) return true;

    const latest = form.getSnapshot();
    if (latest.status !== 'ready' || latest.revision === snapshot.revision) return false;
    const config = decodeConfig(latest.value);
    const currentOverride = sessionOverride(latest.value, sessionId);
    if ((typeof currentOverride === 'boolean' ? currentOverride : config.defaultEnabled) === enabled) return true;
    if (sessionOverride(latest.user, sessionId) !== sessionOverride(snapshot.user, sessionId)) return false;
    return mutateSessionEnabled(form, latest, sessionId, enabled);
  });
}

export interface ClientConfig {
  nudgeAfter: number;
  resetOnProse: boolean;
  collapsible: boolean;
  summaryOnly: boolean;
  summaryRender: SummaryRender;
  bodyExpandedByDefault: boolean;
  showTime: boolean;
  cardPlacement: CardPlacement;
  defaultEnabled: boolean;
  sessionOverrides: SessionOverrides;
}

export const DEFAULT_CLIENT_CONFIG: ClientConfig = {
  nudgeAfter: DEFAULT_NUDGE_AFTER,
  resetOnProse: DEFAULT_RESET_ON_PROSE,
  collapsible: DEFAULT_COLLAPSIBLE,
  summaryOnly: DEFAULT_SUMMARY_ONLY,
  summaryRender: DEFAULT_SUMMARY_RENDER,
  bodyExpandedByDefault: DEFAULT_BODY_EXPANDED_BY_DEFAULT,
  showTime: DEFAULT_SHOW_TIME,
  cardPlacement: DEFAULT_CARD_PLACEMENT,
  defaultEnabled: DEFAULT_ENABLED,
  sessionOverrides: {},
};

function readOverrides(value: unknown): Record<string, boolean> {
  if (!isRecord(value)) return {};
  const overrides: Record<string, boolean> = {};
  for (const [sessionId, enabled] of Object.entries(value)) {
    if (typeof enabled === 'boolean') overrides[sessionId] = enabled;
  }
  return overrides;
}

export function readConfig(snapshot: ConfigSnapshot): ClientConfig | undefined {
  if (snapshot.status === 'unavailable') return undefined;
  return decodeConfig(snapshot.value);
}

function decodeConfig(section: unknown): ClientConfig {
  const value = isRecord(section) ? section : {};
  const rawThreshold = value['nudgeAfter'];
  const nudgeAfter = typeof rawThreshold === 'number' && Number.isFinite(rawThreshold)
    ? Math.min(MAX_NUDGE_AFTER, Math.max(0, Math.floor(rawThreshold)))
    : DEFAULT_CLIENT_CONFIG.nudgeAfter;
  const rawResetOnProse = value['resetOnProse'];
  const resetOnProse = typeof rawResetOnProse === 'boolean' ? rawResetOnProse : DEFAULT_CLIENT_CONFIG.resetOnProse;
  const rawCollapsible = value['collapsible'];
  const collapsible = typeof rawCollapsible === 'boolean' ? rawCollapsible : DEFAULT_CLIENT_CONFIG.collapsible;
  const rawSummaryOnly = value['summaryOnly'];
  const summaryOnly = typeof rawSummaryOnly === 'boolean' ? rawSummaryOnly : DEFAULT_CLIENT_CONFIG.summaryOnly;
  const rawSummaryRender = value['summaryRender'];
  const summaryRender = SUMMARY_RENDERS.find(render => render === rawSummaryRender)
    ?? (LEGACY_SUMMARY_RENDERS.find(render => render === rawSummaryRender) === undefined ? undefined : DEFAULT_CLIENT_CONFIG.summaryRender)
    ?? DEFAULT_CLIENT_CONFIG.summaryRender;
  const rawBodyExpanded = value['bodyExpandedByDefault'];
  const bodyExpandedByDefault = typeof rawBodyExpanded === 'boolean' ? rawBodyExpanded : DEFAULT_CLIENT_CONFIG.bodyExpandedByDefault;
  const rawShowTime = value['showTime'];
  const showTime = typeof rawShowTime === 'boolean' ? rawShowTime : DEFAULT_CLIENT_CONFIG.showTime;
  const rawPlacement = value['cardPlacement'];
  const cardPlacement = CARD_PLACEMENTS.find(placement => placement === rawPlacement) ?? DEFAULT_CLIENT_CONFIG.cardPlacement;
  const rawDefaultEnabled = value['defaultEnabled'];
  const defaultEnabled = typeof rawDefaultEnabled === 'boolean' ? rawDefaultEnabled : DEFAULT_CLIENT_CONFIG.defaultEnabled;
  const sessionOverrides = readOverrides(value['sessionOverrides']);
  return { nudgeAfter, resetOnProse, collapsible, summaryOnly, summaryRender, bodyExpandedByDefault, showTime, cardPlacement, defaultEnabled, sessionOverrides };
}
