import type { Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import { GRILLING_FIELDS, grillingEnabled } from './grilling-settings.ts';

export const PLUGIN_NAME = 'dsh-matt-plus';

export type PluginConfig = Partial<Record<(typeof GRILLING_FIELDS)[number], Volatile<boolean | undefined>>>;

export const Config = z.object({
  grillingEnhanced: z.boolean().volatile(),
  formTool: z.boolean().volatile(),
  grillingSkill: z.boolean().volatile(),
});

const FIELDS: readonly string[] = GRILLING_FIELDS;

export function assertKnownConfig(config: unknown): void {
  if (config === undefined || config === null) return;
  if (typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError(PLUGIN_NAME + ': config must be an object');
  }
  const unknown = Object.keys(config).filter((key) => !FIELDS.includes(key));
  if (unknown.length === 0) return;
  throw new TypeError(PLUGIN_NAME + ': unknown config key(s) '
    + unknown.map((key) => JSON.stringify(key)).join(', ')
    + '; this row takes ' + FIELDS.join(' and '));
}

export function configOn(config: PluginConfig | undefined): boolean {
  return grillingEnabled(Object.fromEntries(GRILLING_FIELDS.map((key) => [key, config?.[key]?.get?.()])));
}
