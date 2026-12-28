import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { BalanceReading, Reading } from '../gauges/types';
import type { SourceDefinition, SourceSchema } from './registry';

export const GROK_SOURCE_ID = 'grok';

export const GROK_PROVIDER = 'grok';

export const GROK_INTERVAL_MS = 5 * 60_000;

export const XAI_MANAGEMENT_KEY = 'XAI_MANAGEMENT_KEY';

export const XAI_MANAGEMENT_BASE = 'https://management-api.x.ai';

const CHECKPOINT_DAYS = 62;

export interface GrokCheckpoint {
  readonly date: string;
  readonly spent: number;
}

export interface GrokTeam {
  readonly id: string;
  readonly balance: number;
  readonly spent: number;
  readonly checkpoints: readonly GrokCheckpoint[];
}

export interface GrokUsage {
  readonly balance: number | null;
  readonly today: number | null;
  readonly week: number | null;
  readonly month: number | null;
  readonly trackedSince?: string | null;
  readonly teams?: readonly GrokTeam[];
}

const checkpointSchema = z.object({ date: z.string(), spent: z.number() });

const teamSchema = z.object({
  id: z.string(),
  balance: z.number(),
  spent: z.number(),
  checkpoints: z.array(checkpointSchema),
});

export const grokUsageSchema: SourceSchema = z.object({
  balance: z.number().nullable(),
  today: z.number().nullable(),
  week: z.number().nullable(),
  month: z.number().nullable(),
  trackedSince: z.string().nullable().optional(),
  teams: z.array(teamSchema).optional(),
});

const centsSchema = z.object({ val: z.union([z.string(), z.number()]) });

const balanceResponseSchema = z.object({
  total: centsSchema,
  changes: z
    .array(
      z.object({
        changeOrigin: z.string().optional(),
        topupStatus: z.string().nullable().optional(),
        amount: centsSchema.nullable().optional(),
      }),
    )
    .default([]),
});

const validationResponseSchema = z.object({
  teamId: z.string().optional(),
  scopeId: z.string().optional(),
});

export interface GrokLedger {
  readonly balance: number;
  readonly spent: number;
}

export function parseGrokLedger(raw: unknown): GrokLedger {
  const { total, changes } = balanceResponseSchema.parse(raw);
  const balance = -Number(total.val) / 100;
  let credited = 0;
  for (const change of changes) {
    if (change.changeOrigin === 'SPEND' || change.amount == null) {
      continue;
    }
    if (change.topupStatus && change.topupStatus !== 'SUCCEEDED') {
      continue;
    }
    credited += -Number(change.amount.val) / 100;
  }
  return { balance, spent: round(Math.max(0, credited - balance)) };
}

export function advanceTeam(
  previous: GrokTeam | undefined,
  id: string,
  ledger: GrokLedger,
  now: Date,
): GrokTeam {
  const today = utcDay(now);
  const oldest = shiftDay(today, -CHECKPOINT_DAYS);
  const kept = (previous?.checkpoints ?? []).filter(
    (checkpoint) => checkpoint.date >= oldest && checkpoint.date <= today,
  );
  const checkpoints = kept.some((checkpoint) => checkpoint.date === today)
    ? kept
    : [...kept, { date: today, spent: ledger.spent }];
  return { id, balance: ledger.balance, spent: ledger.spent, checkpoints };
}

export function spentSince(team: GrokTeam, from: string): number {
  const baseline = team.checkpoints
    .filter((checkpoint) => checkpoint.date >= from)
    .sort((a, b) => a.date.localeCompare(b.date))[0];
  return baseline === undefined ? 0 : round(Math.max(0, team.spent - baseline.spent));
}

export function summariseTeams(teams: readonly GrokTeam[], now: Date): GrokUsage {
  const today = utcDay(now);
  const weekStart = mondayOf(today);
  const monthStart = `${today.slice(0, 8)}01`;
  const sum = (pick: (team: GrokTeam) => number) =>
    round(teams.reduce((total, team) => total + pick(team), 0));
  const firstDates = teams
    .map((team) => team.checkpoints.map((checkpoint) => checkpoint.date).sort()[0])
    .filter((date): date is string => date !== undefined)
    .sort();
  return {
    balance: sum((team) => team.balance),
    today: sum((team) => spentSince(team, today)),
    week: sum((team) => spentSince(team, weekStart)),
    month: sum((team) => spentSince(team, monthStart)),
    trackedSince: trackedAfter(firstDates[firstDates.length - 1], monthStart),
    teams,
  };
}

export function grokReadings(value: unknown, at: Date): readonly Reading[] {
  if (!isGrokUsage(value) || value.balance === null) {
    return [];
  }
  const reading: BalanceReading = {
    kind: 'balance',
    provider: GROK_PROVIDER,
    window: 'balance',
    label: 'Balance',
    at,
    balance: Math.max(0, value.balance),
    topUp: Math.max(0, value.balance),
    resetsAt: null,
  };
  return [reading];
}

export function isGrokUsage(value: unknown): value is GrokUsage {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const usage = value as Record<string, unknown>;
  return ['balance', 'today', 'week', 'month'].every(
    (key) => usage[key] === null || typeof usage[key] === 'number',
  );
}

export type GrokFetcher = (context: SourceFetchContext) => Promise<GrokUsage>;

export function createGrokFetcher(options: {
  readonly managementKeys?: readonly string[];
  readonly fetchImpl?: typeof globalThis.fetch;
}): GrokFetcher {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  return async ({ signal, now, previous }) => {
    const keys = options.managementKeys ?? [];
    if (keys.length === 0) {
      throw new Error(`Grok is not configured: set ${XAI_MANAGEMENT_KEY} in Doppler`);
    }
    const call = async (key: string, path: string): Promise<unknown> => {
      const response = await fetchImpl(`${XAI_MANAGEMENT_BASE}${path}`, {
        headers: { authorization: `Bearer ${key}` },
        signal,
      });
      if (!response.ok) {
        throw new Error(`xai ${path.split('/').slice(-1)[0]} responded ${response.status}`);
      }
      return response.json();
    };
    const earlier = new Map(
      (isGrokUsage(previous) ? previous.teams ?? [] : []).map((team) => [team.id, team]),
    );
    const teams = await Promise.all(
      keys.map(async (key) => {
        const validation = validationResponseSchema.parse(
          await call(key, '/auth/management-keys/validation'),
        );
        const id = validation.teamId || validation.scopeId;
        if (id === undefined || id === '') {
          throw new Error('xai management key is not scoped to a team');
        }
        const ledger = parseGrokLedger(
          await call(key, `/v1/billing/teams/${encodeURIComponent(id)}/prepaid/balance`),
        );
        return advanceTeam(earlier.get(id), id, ledger, now);
      }),
    );
    return summariseTeams(teams, now);
  };
}

export const grokSource: SourceDefinition = {
  id: GROK_SOURCE_ID,
  intervalMs: GROK_INTERVAL_MS,
  credentials: [XAI_MANAGEMENT_KEY],
  schema: grokUsageSchema,
  readings: grokReadings,
};

function trackedAfter(first: string | undefined, monthStart: string): string | null {
  return first !== undefined && first > monthStart ? first : null;
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

function utcDay(instant: Date): string {
  return instant.toISOString().slice(0, 10);
}

function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, date! + days)).toISOString().slice(0, 10);
}

function mondayOf(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const weekday = new Date(Date.UTC(year!, month! - 1, date!)).getUTCDay();
  return shiftDay(day, -((weekday + 6) % 7));
}
