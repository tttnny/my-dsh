import z from '@deepseek-ai/schemastery';
import type { Volatile } from '@deepseek-ai/cordis';
import {
  CARD_PLACEMENTS,
  DEFAULT_BODY_EXPANDED_BY_DEFAULT,
  DEFAULT_CARD_PLACEMENT,
  DEFAULT_COLLAPSIBLE,
  DEFAULT_ENABLED,
  DEFAULT_RESET_ON_PROSE,
  DEFAULT_SHOW_TIME,
  DEFAULT_SUMMARY_ONLY,
  DEFAULT_SUMMARY_RENDER,
  MAX_NUDGE_AFTER,
  NUDGE_THRESHOLD_FIELDS,
  SUMMARY_RENDERS,
  enabledFor,
  resolveNudgeThreshold,
  type NudgeMode,
  type SessionOverrides,
} from './shared/config.js';

export interface PluginConfig {
  nudgeAfter: Volatile<number | undefined>;
  nudgeAfterPtc: Volatile<number | undefined>;
  nudgeAfterNative: Volatile<number | undefined>;
  resetOnProse: Volatile<boolean>;
  collapsible: Volatile<boolean>;
  summaryOnly: Volatile<boolean>;
  summaryRender: Volatile<string>;
  bodyExpandedByDefault: Volatile<boolean>;
  showTime: Volatile<boolean>;
  cardPlacement: Volatile<string>;
  defaultEnabled: Volatile<boolean>;
  sessionOverrides: Volatile<SessionOverrides>;
}

export const Config = z.object({
  nudgeAfter: z.number().min(0).max(MAX_NUDGE_AFTER).volatile(),
  nudgeAfterPtc: z.number().min(0).max(MAX_NUDGE_AFTER).volatile(),
  nudgeAfterNative: z.number().min(0).max(MAX_NUDGE_AFTER).volatile(),
  resetOnProse: z.boolean().default(DEFAULT_RESET_ON_PROSE).volatile(),
  collapsible: z.boolean().default(DEFAULT_COLLAPSIBLE).volatile(),
  summaryOnly: z.boolean().default(DEFAULT_SUMMARY_ONLY).volatile(),
  summaryRender: z.union(SUMMARY_RENDERS.map(value => z.const(value)))
    .default(DEFAULT_SUMMARY_RENDER)
    .volatile(),
  bodyExpandedByDefault: z.boolean().default(DEFAULT_BODY_EXPANDED_BY_DEFAULT).volatile(),
  showTime: z.boolean().default(DEFAULT_SHOW_TIME).volatile(),
  cardPlacement: z.union(CARD_PLACEMENTS.map(value => z.const(value)))
    .default(DEFAULT_CARD_PLACEMENT)
    .volatile(),
  defaultEnabled: z.boolean().default(DEFAULT_ENABLED).volatile(),
  sessionOverrides: z.dict(z.boolean()).default({}).volatile(),
});

export function nudgeAfterOf(config: PluginConfig, mode: NudgeMode): number {
  return resolveNudgeThreshold(mode, config[NUDGE_THRESHOLD_FIELDS[mode]].get(), config.nudgeAfter.get());
}

export function isEnabledFor(config: PluginConfig, sessionId: string): boolean {
  return enabledFor(config.sessionOverrides.get(), config.defaultEnabled.get(), sessionId);
}
