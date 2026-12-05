export const GRILLING_FIELD = 'grillingEnhanced';
export const GRILLING_FIELDS = [GRILLING_FIELD, 'formTool', 'grillingSkill'] as const;

export function grillingEnabled(value: Partial<Record<string, unknown>>): boolean {
  const enhanced = value[GRILLING_FIELD];
  return typeof enhanced === 'boolean' ? enhanced : value.formTool !== false && value.grillingSkill !== false;
}
