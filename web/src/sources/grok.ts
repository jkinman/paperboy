import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { BalanceReading, Reading } from '../gauges/types';
import type { SourceDefinition, SourceSchema } from './registry';

export const GROK_SOURCE_ID = 'grok';

export const GROK_PROVIDER = 'grok';

export const GROK_INTERVAL_MS = 15 * 60_000;

export const XAI_MANAGEMENT_KEY = 'XAI_MANAGEMENT_KEY';

export const XAI_TEAM_ID = 'XAI_TEAM_ID';

export const XAI_MANAGEMENT_BASE = 'https://management-api.x.ai';

export interface GrokUsage {
  readonly balance: number | null;
  readonly today: number | null;
  readonly week: number | null;
  readonly month: number | null;
}

const nullableNumber = z.number().nullable();

export const grokUsageSchema: SourceSchema = z.object({
  balance: nullableNumber,
  today: nullableNumber,
  week: nullableNumber,
  month: nullableNumber,
});

const centsSchema = z.object({ val: z.union([z.string(), z.number()]) });

const balanceResponseSchema = z.object({ total: centsSchema });

const validationResponseSchema = z.object({
  teamId: z.string().optional(),
  scopeId: z.string().optional(),
  scope: z.string().optional(),
});

const usageResponseSchema = z.object({
  timeSeries: z
    .array(
      z.object({
        dataPoints: z.array(
          z.object({ timestamp: z.string(), values: z.array(z.number()) }),
        ),
      }),
    )
    .default([]),
});

export function parseGrokBalance(raw: unknown): number {
  const { total } = balanceResponseSchema.parse(raw);
  return -Number(total.val) / 100;
}

export function grokSpendWindows(
  raw: unknown,
  now: Date,
): Pick<GrokUsage, 'today' | 'week' | 'month'> {
  const { timeSeries } = usageResponseSchema.parse(raw);
  const today = utcDay(now);
  const weekStart = mondayOf(today);
  const monthStart = `${today.slice(0, 8)}01`;
  const totals = { today: 0, week: 0, month: 0 };
  for (const series of timeSeries) {
    for (const point of series.dataPoints) {
      const day = point.timestamp.slice(0, 10);
      const usd = point.values[0] ?? 0;
      if (day === today) {
        totals.today += usd;
      }
      if (day >= weekStart && day <= today) {
        totals.week += usd;
      }
      if (day >= monthStart && day <= today) {
        totals.month += usd;
      }
    }
  }
  return totals;
}

export function grokUsageRequest(now: Date): unknown {
  const today = utcDay(now);
  const weekStart = mondayOf(today);
  const monthStart = `${today.slice(0, 8)}01`;
  const start = weekStart < monthStart ? weekStart : monthStart;
  return {
    analyticsRequest: {
      timeRange: {
        startTime: `${start} 00:00:00`,
        endTime: `${shiftDay(today, 1)} 00:00:00`,
        timezone: 'UTC',
      },
      timeUnit: 'TIME_UNIT_DAY',
      values: [{ name: 'usd', aggregation: 'AGGREGATION_SUM' }],
      groupBy: [],
      filters: [],
    },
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
  readonly managementKey?: string;
  readonly teamId?: string;
  readonly fetchImpl?: typeof globalThis.fetch;
}): GrokFetcher {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  return async ({ signal, now }) => {
    const key = options.managementKey;
    if (key === undefined || key === '') {
      throw new Error(`Grok is not configured: set ${XAI_MANAGEMENT_KEY} in Doppler`);
    }
    const headers = { authorization: `Bearer ${key}` };
    const call = async (path: string, init: RequestInit = {}): Promise<unknown> => {
      const response = await fetchImpl(`${XAI_MANAGEMENT_BASE}${path}`, {
        ...init,
        headers: { ...headers, ...(init.headers ?? {}) },
        signal,
      });
      if (!response.ok) {
        throw new Error(`xai ${path.split('/').slice(-1)[0]} responded ${response.status}`);
      }
      return response.json();
    };

    let teamId = options.teamId;
    if (teamId === undefined || teamId === '') {
      const validation = validationResponseSchema.parse(
        await call('/auth/management-keys/validation'),
      );
      teamId = validation.teamId || validation.scopeId;
      if (teamId === undefined || teamId === '') {
        throw new Error(`Grok key has no team: set ${XAI_TEAM_ID} in Doppler`);
      }
    }
    const team = encodeURIComponent(teamId);

    const [balanceResult, usageResult] = await Promise.allSettled([
      call(`/v1/billing/teams/${team}/prepaid/balance`),
      call(`/v1/billing/teams/${team}/usage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(grokUsageRequest(now)),
      }),
    ]);
    if (balanceResult.status === 'rejected' && usageResult.status === 'rejected') {
      throw balanceResult.reason;
    }
    const balance =
      balanceResult.status === 'fulfilled' ? parseGrokBalance(balanceResult.value) : null;
    const spend =
      usageResult.status === 'fulfilled'
        ? grokSpendWindows(usageResult.value, now)
        : { today: null, week: null, month: null };
    return { balance, ...spend };
  };
}

export const grokSource: SourceDefinition = {
  id: GROK_SOURCE_ID,
  intervalMs: GROK_INTERVAL_MS,
  credentials: [XAI_MANAGEMENT_KEY],
  schema: grokUsageSchema,
  readings: grokReadings,
};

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
