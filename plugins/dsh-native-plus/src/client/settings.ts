import { defaultConfig, normalizeConfig, type Config } from './schema.ts';

export const ROOT_ATTRIBUTE = 'data-native-plus';
export const ACTIVITY_ROOT_ATTRIBUTE = 'data-np-activity';

export interface Projection {
  attributes: Record<string, string | null>;
  variables: Record<string, string | null>;
}

export type Settings = Config;

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze(defaultConfig());

export function normalizeSettings(raw: Partial<Record<string, unknown>> | undefined | null): Settings {
  return normalizeConfig(raw);
}

export const ROOT_VARIABLES: readonly string[] = ['--np-line-height', '--np-p-gap'];

export function projectSettings(settings: Settings, enabled = true): Projection {
  if (!enabled) {
    const variables: Record<string, null> = {};
    for (const name of ROOT_VARIABLES) variables[name] = null;
    return { attributes: { [ROOT_ATTRIBUTE]: null, [ACTIVITY_ROOT_ATTRIBUTE]: null }, variables };
  }

  return {
    attributes: { [ROOT_ATTRIBUTE]: settings.bodyDecoration ? 'on' : null, [ACTIVITY_ROOT_ATTRIBUTE]: settings.workspaceActivity ? 'on' : null },
    variables: {
      '--np-line-height': String(Number(settings.lineHeight)),
      '--np-p-gap': `${Number(settings.paragraphGap)}px`,
    },
  };
}

export function applyProjection(root: HTMLElement, projection: Projection): void {
  for (const [attribute, value] of Object.entries(projection.attributes)) {
    if (value === null) root.removeAttribute(attribute);
    else root.setAttribute(attribute, value);
  }
  for (const [property, value] of Object.entries(projection.variables)) {
    if (value === null) root.style.removeProperty(property);
    else root.style.setProperty(property, value);
  }
}

export function clearProjection(root: HTMLElement): void {
  applyProjection(root, projectSettings(normalizeSettings(undefined), false));
}
