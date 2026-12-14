import type { ConfigForm as HostConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';
import {
  DEFAULT_BODY_EXPANDED_BY_DEFAULT,
  DEFAULT_COLLAPSIBLE,
  DEFAULT_ENABLED,
  DEFAULT_NUDGE_AFTER,
  DEFAULT_RESET_ON_PROSE,
  DEFAULT_SHOW_TIME,
  DEFAULT_SUMMARY_ONLY,
  DEFAULT_SUMMARY_RENDER,
  NUDGE_THRESHOLD_FIELDS,
  SETTINGS_NAMESPACE,
  SUMMARY_RENDERS,
  normalizeSummaryRender,
  resolveNudgeThreshold,
  type NudgeMode,
  type SessionOverrides,
  type SummaryRender,
} from '../shared/config.js';

export {
  DEFAULT_BODY_EXPANDED_BY_DEFAULT,
  DEFAULT_COLLAPSIBLE,
  DEFAULT_ENABLED,
  DEFAULT_NUDGE_AFTER,
  DEFAULT_RESET_ON_PROSE,
  DEFAULT_SHOW_TIME,
  DEFAULT_SUMMARY_ONLY,
  DEFAULT_SUMMARY_RENDER,
  MAX_NUDGE_AFTER,
  NUDGE_THRESHOLD_FIELDS,
  SETTINGS_NAMESPACE,
  SUMMARY_RENDERS,
  enabledFor,
  normalizeSummaryRender,
} from '../shared/config.js';

export type { NudgeMode, SessionOverrides, SummaryRender } from '../shared/config.js';

export const BUNDLE_NAME = '@lynn123411/dsh-notify-user';

export const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config';

export const MODEL_OPTIONS_SLOT = 'conversation.input.model.options';

export const MODEL_PANE_SLOT = 'conversation.input.model.pane';

export const MODEL_PANE_KEY = 'notify-user';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type ConfigForm = Pick<HostConfigForm<unknown>, 'getSnapshot' | 'subscribe' | 'set' | 'mutate'>;

type HostConfigSnapshot = ReturnType<ConfigForm['getSnapshot']>;

export type ConfigSnapshot = Omit<HostConfigSnapshot, 'status' | 'error'> & {
  status: HostConfigSnapshot['status'] | 'error';
  error?: string;
};

const writeQueues = new WeakMap<ConfigForm, Promise<void>>();

export function enqueueConfigWrite<T>(form: ConfigForm, operation: () => Promise<T>): Promise<T> {
  const task = (writeQueues.get(form) ?? Promise.resolve()).then(operation);
  writeQueues.set(form, task.then(() => {}, () => {}));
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

export function writeSessionEnabled(form: ConfigForm, sessionId: string, enabled: boolean): Promise<boolean | undefined> {
  return enqueueConfigWrite(form, async () => {
    const snapshot = form.getSnapshot();
    if (snapshot.status !== 'ready' || !snapshot.writable) return undefined;
    if (await mutateSessionEnabled(form, snapshot, sessionId, enabled)) return true;

    const latest = form.getSnapshot();
    if (latest.status !== 'ready' || !latest.writable || latest.revision === snapshot.revision) return false;
    const config = decodeConfig(latest.value);
    const currentOverride = sessionOverride(latest.value, sessionId);
    if ((typeof currentOverride === 'boolean' ? currentOverride : config.defaultEnabled) === enabled) return true;
    if (sessionOverride(latest.user, sessionId) !== sessionOverride(snapshot.user, sessionId)) return false;
    return mutateSessionEnabled(form, latest, sessionId, enabled);
  });
}

export interface ClientConfig {
  nudgeAfter: Readonly<Record<NudgeMode, number>>;
  resetOnProse: boolean;
  collapsible: boolean;
  summaryOnly: boolean;
  summaryRender: SummaryRender;
  bodyExpandedByDefault: boolean;
  showTime: boolean;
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
  if (snapshot.status !== 'ready') return undefined;
  return decodeConfig(snapshot.value);
}

function decodeConfig(section: unknown): ClientConfig {
  const value = isRecord(section) ? section : {};
  const nudgeAfter = {
    ptc: resolveNudgeThreshold('ptc', value[NUDGE_THRESHOLD_FIELDS.ptc]),
    native: resolveNudgeThreshold('native', value[NUDGE_THRESHOLD_FIELDS.native]),
  };
  const rawResetOnProse = value['resetOnProse'];
  const resetOnProse = typeof rawResetOnProse === 'boolean' ? rawResetOnProse : DEFAULT_CLIENT_CONFIG.resetOnProse;
  const rawCollapsible = value['collapsible'];
  const collapsible = typeof rawCollapsible === 'boolean' ? rawCollapsible : DEFAULT_CLIENT_CONFIG.collapsible;
  const rawSummaryOnly = value['summaryOnly'];
  const summaryOnly = typeof rawSummaryOnly === 'boolean' ? rawSummaryOnly : DEFAULT_CLIENT_CONFIG.summaryOnly;
  const summaryRender = normalizeSummaryRender(value['summaryRender']);
  const rawBodyExpanded = value['bodyExpandedByDefault'];
  const bodyExpandedByDefault = typeof rawBodyExpanded === 'boolean' ? rawBodyExpanded : DEFAULT_CLIENT_CONFIG.bodyExpandedByDefault;
  const rawShowTime = value['showTime'];
  const showTime = typeof rawShowTime === 'boolean' ? rawShowTime : DEFAULT_CLIENT_CONFIG.showTime;
  const rawDefaultEnabled = value['defaultEnabled'];
  const defaultEnabled = typeof rawDefaultEnabled === 'boolean' ? rawDefaultEnabled : DEFAULT_CLIENT_CONFIG.defaultEnabled;
  const sessionOverrides = readOverrides(value['sessionOverrides']);
  return { nudgeAfter, resetOnProse, collapsible, summaryOnly, summaryRender, bodyExpandedByDefault, showTime, defaultEnabled, sessionOverrides };
}
