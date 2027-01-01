export const PSTACK_ROLE_IDS = [
  'feature-refactoring',
  'bug-fix',
  'perf-issue',
  'hillclimb',
  'judgment-prose',
  'arena-runners',
  'arena-cross-judge-pool',
  'swarm-workers',
  'interrogate-reviewers',
] as const;

export type PstackRoleId = typeof PSTACK_ROLE_IDS[number];

export interface PstackRoleDefinition {
  readonly id: PstackRoleId;
  readonly label: string;
}

export const PSTACK_ROLES: readonly PstackRoleDefinition[] = [
  { id: 'feature-refactoring', label: 'feature, refactoring' },
  { id: 'bug-fix', label: 'bug-fix' },
  { id: 'perf-issue', label: 'perf-issue' },
  { id: 'hillclimb', label: 'hillclimb' },
  { id: 'judgment-prose', label: 'judgment and prose' },
  { id: 'arena-runners', label: 'arena runners' },
  { id: 'arena-cross-judge-pool', label: 'arena cross-judge pool' },
  { id: 'swarm-workers', label: 'swarm workers' },
  { id: 'interrogate-reviewers', label: 'interrogate reviewers' },
];

export interface PstackSeat {
  readonly inherit: boolean;
  readonly provider: string;
  readonly model: string;
  readonly effort: string;
}

export type PstackRoleTable = Record<PstackRoleId, PstackSeat[]>;

export const INHERIT_SEAT: PstackSeat = { inherit: true, provider: '', model: '', effort: '' };

export function isPstackRoleId(value: unknown): value is PstackRoleId {
  return typeof value === 'string' && (PSTACK_ROLE_IDS as readonly string[]).includes(value);
}

export function defaultPstackRoles(): PstackRoleTable {
  return Object.fromEntries(PSTACK_ROLE_IDS.map(id => [id, [{ ...INHERIT_SEAT }]])) as PstackRoleTable;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function readSeat(value: unknown): PstackSeat {
  if (value === 'inherit-parent' || value === 'auto') return { ...INHERIT_SEAT };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { ...INHERIT_SEAT };
  const record = value as Record<string, unknown>;
  const inherit = record.inherit !== false && (record.inherit === true || text(record.provider) === '' || text(record.model) === '');
  if (inherit) return { ...INHERIT_SEAT };
  return {
    inherit: false,
    provider: text(record.provider),
    model: text(record.model),
    effort: text(record.effort),
  };
}

export function normalizePstackRoles(value: unknown): PstackRoleTable {
  const source = typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : {};
  const result = defaultPstackRoles();
  for (const id of PSTACK_ROLE_IDS) {
    const raw = source[id];
    if (!Array.isArray(raw)) continue;
    const seats = raw.map(readSeat);
    if (seats.length > 0) result[id] = seats;
  }
  return result;
}

export function seatRoute(seat: PstackSeat): { provider: string; model: string; effort: string } | undefined {
  if (seat.inherit || seat.provider === '' || seat.model === '') return undefined;
  return { provider: seat.provider, model: seat.model, effort: seat.effort };
}
