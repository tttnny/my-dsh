
import type { Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type Schema from '@deepseek-ai/schemastery';
import { resolveEndpointUrl } from './endpoint.ts';
import { numberTypeRows } from './judge-prompt.ts';
import type { TypeRow } from './types.ts';
import { DEFAULT_ENABLED, SESSION_CHOICES, type SessionOverrides } from '../enablement.ts';
import { DEFAULT_TAKEOVER_MODE, LEGACY_TAKEOVER_MODES, TAKEOVER_MODES, resolveTakeoverSettings, type StoredTakeoverMode, type TakeoverMode } from '../contract.ts';
import { defaultPstackRoles, normalizePstackRoles, type PstackRoleTable, type PstackSeat } from '../pstack/roles.ts';

const TypeRowSchema = z.object({
  stableId: z.string().default(''),
  enabled: z.boolean().default(true),
  description: z.string().default(''),
  provider: z.string().default(''),
  model: z.string().default(''),
  effort: z.string().default(''),
  useDefaultEffort: z.const(true),
});

const FixedRouteSchema = z.object({
  provider: z.string().default(''),
  model: z.string().default(''),
  effort: z.string().default(''),
  useDefaultEffort: z.const(true),
});

const SessionChoiceSchema = z.union([...SESSION_CHOICES, ...LEGACY_TAKEOVER_MODES].map(choice => z.const(choice)));

const PstackSeatSchema = z.object({
  inherit: z.boolean().default(true),
  provider: z.string().default(''),
  model: z.string().default(''),
  effort: z.string().default(''),
});

export const Config: Schema = z.object({
  enabled: z.boolean().default(DEFAULT_ENABLED).volatile(),
  takeoverMode: z.union([...TAKEOVER_MODES, ...LEGACY_TAKEOVER_MODES].map(mode => z.const(mode))).default(DEFAULT_TAKEOVER_MODE).volatile(),
  forceRoute: z.boolean().volatile(),
  sessionOverrides: z.dict(z.union([z.boolean(), SessionChoiceSchema])).default({}).volatile(),
  logEnabled: z.boolean().default(true).volatile(),
  logDetails: z.boolean().default(true).volatile(),
  endpointUrl: z.string().default('').volatile(),
  judgeModel: z.string().default('').volatile(),
  fixedRoute: FixedRouteSchema.default({}).volatile(),
  rows: z.array(TypeRowSchema).default([]).volatile(),
  pstackRoles: z.dict(z.array(PstackSeatSchema)).default(defaultPstackRoles()).volatile(),
});

export interface PluginConfigRefs {
  readonly enabled: Volatile<boolean>;
  readonly takeoverMode: Volatile<StoredTakeoverMode>;
  readonly forceRoute?: Volatile<boolean>;
  readonly sessionOverrides: Volatile<SessionOverrides>;
  readonly logEnabled: Volatile<boolean>;
  readonly logDetails?: Volatile<boolean>;
  readonly endpointUrl: Volatile<string>;
  readonly judgeModel: Volatile<string>;
  readonly fixedRoute: Volatile<FixedRouteConfig>;
  readonly rows: Volatile<StoredRow[]>;
  readonly pstackRoles: Volatile<Record<string, PstackSeat[]>>;
}

export interface FixedRouteConfig {
  provider: string;
  model: string;
  effort: string;
  useDefaultEffort?: true;
}

export interface StoredRow {
  stableId?: string;
  enabled: boolean;
  description: string;
  provider: string;
  model: string;
  effort: string;
  useDefaultEffort?: true;
}

export interface ResolvedConfig {
  enabled: boolean;
  takeoverMode: TakeoverMode;
  forceRoute: boolean;
  sessionOverrides: SessionOverrides;
  logEnabled: boolean;
  logDetails: boolean;
  endpointUrl: string;
  judgeModel: string;
  fixedRoute: FixedRouteConfig;
  rows: TypeRow[];
  pstackRoles: PstackRoleTable;
}

export function readConfigRows(stored: readonly StoredRow[]): TypeRow[] {
  return numberTypeRows((Array.isArray(stored) ? stored : []).map((row) => ({
    stableId: typeof row?.stableId === 'string' ? row.stableId : '',
    enabled: row?.enabled !== false,
    description: typeof row?.description === 'string' ? row.description : '',
    provider: typeof row?.provider === 'string' ? row.provider : '',
    model: typeof row?.model === 'string' ? row.model : '',
    effort: typeof row?.effort === 'string' ? row.effort : '',
    ...(row?.useDefaultEffort === true ? { useDefaultEffort: true as const } : {}),
  })));
}

export function readConfigState(refs: PluginConfigRefs): Omit<ResolvedConfig, 'rows'> {
  const judgeModel = refs.judgeModel.get();
  const storedMode = refs.takeoverMode.get();
  const takeover = resolveTakeoverSettings(storedMode, refs.forceRoute?.get());
  return {
    enabled: refs.enabled.get() ?? DEFAULT_ENABLED,
    takeoverMode: takeover.takeoverMode,
    forceRoute: takeover.forceRoute,
    sessionOverrides: refs.sessionOverrides.get(),
    logEnabled: refs.logEnabled.get() !== false,
    logDetails: refs.logDetails?.get() !== false,
    endpointUrl: resolveEndpointUrl(refs.endpointUrl.get()),
    judgeModel: typeof judgeModel === 'string' ? judgeModel.trim() : '',
    fixedRoute: readFixedRoute(refs.fixedRoute?.get()),
    pstackRoles: normalizePstackRoles(refs.pstackRoles?.get()),
  };
}

export function readFixedRoute(value: FixedRouteConfig | undefined): FixedRouteConfig {
  const record: Record<string, unknown> = typeof value === 'object' && value !== null
    ? value as unknown as Record<string, unknown> : {};
  const text = (key: keyof FixedRouteConfig): string =>
    typeof record[key] === 'string' ? String(record[key]).trim() : '';
  return {
    provider: text('provider'),
    model: text('model'),
    effort: text('effort'),
    ...(record.useDefaultEffort === true ? { useDefaultEffort: true as const } : {}),
  };
}
