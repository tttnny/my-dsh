import type { Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';

export const PLUGIN_NAME = 'dsh-matt-plus';

export type ConfigField = 'formTool' | 'grillingSkill';

export const FORM_TOOL_FIELD: ConfigField = 'formTool';
export const GRILLING_SKILL_FIELD: ConfigField = 'grillingSkill';

export interface PluginConfig {
  formTool: Volatile<boolean>;
  grillingSkill: Volatile<boolean>;
}

export const Config = z.object({
  formTool: z.boolean().default(true).volatile(),
  grillingSkill: z.boolean().default(true).volatile(),
});

const FIELDS: readonly string[] = [FORM_TOOL_FIELD, GRILLING_SKILL_FIELD];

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

export function configOn(config: PluginConfig | undefined, field: ConfigField): boolean {
  return config?.[field]?.get?.() !== false;
}
