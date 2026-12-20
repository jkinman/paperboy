import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { SourceDefinition, SourceSchema } from './registry';

export const GROKBOT_SOURCE_ID = 'grokbot';

export const GROKBOT_INTERVAL_MS = 15 * 60_000;

export const GROKBOT_SUPABASE_URL = 'GROKBOT_SUPABASE_URL';

export const GROKBOT_SUPABASE_KEY = 'GROKBOT_SUPABASE_KEY';

const BOT_ROWS = 10;

export interface GrokBotShare {
  readonly name: string;
  readonly sharePct: number;
}

export interface GrokBotUsage {
  readonly snapshotDate: string;
  readonly capturedAt: string | null;
  readonly weeklyPctUsed: number;
  readonly grokBotPctOfLimit: number | null;
  readonly creditsUsd: number | null;
  readonly resetsAt: string | null;
  readonly resetLabel: string | null;
  readonly bots: readonly GrokBotShare[];
}

export const grokBotUsageSchema: SourceSchema = z.object({
  snapshotDate: z.string(),
  capturedAt: z.string().nullable(),
  weeklyPctUsed: z.number(),
  grokBotPctOfLimit: z.number().nullable(),
  creditsUsd: z.number().nullable(),
  resetsAt: z.string().nullable(),
  resetLabel: z.string().nullable(),
  bots: z.array(z.object({ name: z.string(), sharePct: z.number() })),
});

const dailyRowSchema = z.object({
  snapshot_date: z.string(),
  weekly_pct_used: z.number(),
  credits_remaining_usd: z.number().nullable().optional(),
  reset_at: z.string().nullable().optional(),
  grok_bot_share_of_limit_pct: z.number().nullable().optional(),
  updated_at: z.string().nullable().optional(),
  raw_payload: z
    .object({ captured_at: z.string().nullable().optional() })
    .passthrough()
    .nullable()
    .optional(),
});

const botRowSchema = z.object({
  snapshot_date: z.string(),
  bot_name: z.string(),
  share_pct: z.number(),
});

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

const ZONES: Readonly<Record<string, string>> = {
  PT: 'America/Los_Angeles',
  PST: 'America/Los_Angeles',
  PDT: 'America/Los_Angeles',
  UTC: 'UTC',
};

export function parseResetLabel(label: string, reference: Date): string | null {
  const match = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})\s+at\s+(\d{1,2}):(\d{2})\s*([A-Z]+)?/.exec(label);
  if (match === null) {
    return null;
  }
  const month = MONTHS.indexOf(match[1]!.toLowerCase());
  const zone = ZONES[match[5] ?? 'PT'];
  if (month < 0 || zone === undefined) {
    return null;
  }
  const day = Number(match[2]);
  const hour = Number(match[3]);
  const minute = Number(match[4]);
  const year = reference.getUTCFullYear();
  for (const candidate of [year, year + 1]) {
    const instant = zonedInstant(candidate, month, day, hour, minute, zone);
    if (instant.getTime() >= reference.getTime() - 24 * 60 * 60_000) {
      return instant.toISOString();
    }
  }
  return null;
}

export function shortBotName(name: string): string {
  return name.split(/\s*-\s+|\s+-\s*/)[0]!.trim() || name;
}

export function normaliseGrokBot(
  daily: unknown,
  bots: readonly unknown[],
): GrokBotUsage {
  const row = dailyRowSchema.parse(daily);
  const capturedAt = row.raw_payload?.captured_at ?? row.updated_at ?? null;
  const reference = capturedAt === null ? new Date(`${row.snapshot_date}T12:00:00Z`) : new Date(capturedAt);
  const resetLabel = row.reset_at ?? null;
  return {
    snapshotDate: row.snapshot_date,
    capturedAt,
    weeklyPctUsed: row.weekly_pct_used,
    grokBotPctOfLimit: row.grok_bot_share_of_limit_pct ?? null,
    creditsUsd: row.credits_remaining_usd ?? null,
    resetsAt: resetLabel === null ? null : parseResetLabel(resetLabel, reference),
    resetLabel,
    bots: bots
      .map((entry) => botRowSchema.parse(entry))
      .filter((bot) => bot.snapshot_date === row.snapshot_date)
      .sort((a, b) => b.share_pct - a.share_pct)
      .map((bot) => ({ name: bot.bot_name, sharePct: bot.share_pct })),
  };
}

export function isGrokBotUsage(value: unknown): value is GrokBotUsage {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const usage = value as Partial<GrokBotUsage>;
  return typeof usage.weeklyPctUsed === 'number' && Array.isArray(usage.bots);
}

export type GrokBotFetcher = (context: SourceFetchContext) => Promise<GrokBotUsage>;

export function createGrokBotFetcher(options: {
  readonly url?: string;
  readonly key?: string;
  readonly fetchImpl?: typeof globalThis.fetch;
}): GrokBotFetcher {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  return async ({ signal }) => {
    const { url, key } = options;
    if (!url || !key) {
      throw new Error(
        `Grok Bot is not configured: set ${GROKBOT_SUPABASE_URL} and ${GROKBOT_SUPABASE_KEY} in Doppler`,
      );
    }
    const base = `${url.replace(/\/+$/, '')}/rest/v1`;
    const get = async (path: string): Promise<unknown[]> => {
      const response = await fetchImpl(`${base}/${path}`, {
        headers: { apikey: key, authorization: `Bearer ${key}` },
        signal,
      });
      if (!response.ok) {
        throw new Error(`supabase ${path.split('?')[0]} responded ${response.status}`);
      }
      const body: unknown = await response.json();
      return Array.isArray(body) ? body : [];
    };
    const [daily] = await get('grokbot_daily_usage?select=*&order=snapshot_date.desc&limit=1');
    if (daily === undefined) {
      throw new Error('supabase grokbot_daily_usage has no rows');
    }
    const date = dailyRowSchema.parse(daily).snapshot_date;
    const bots = await get(
      `grokbot_bot_usage_daily?select=snapshot_date,bot_name,share_pct&snapshot_date=eq.${encodeURIComponent(date)}&order=share_pct.desc&limit=${BOT_ROWS}`,
    );
    return normaliseGrokBot(daily, bots);
  };
}

export const grokBotSource: SourceDefinition = {
  id: GROKBOT_SOURCE_ID,
  intervalMs: GROKBOT_INTERVAL_MS,
  credentials: [GROKBOT_SUPABASE_URL, GROKBOT_SUPABASE_KEY],
  schema: grokBotUsageSchema,
};

function zonedInstant(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  zone: string,
): Date {
  const guess = Date.UTC(year, month, day, hour, minute);
  const offset = zoneOffsetMs(new Date(guess), zone);
  const first = new Date(guess - offset);
  const corrected = zoneOffsetMs(first, zone);
  return corrected === offset ? first : new Date(guess - corrected);
}

function zoneOffsetMs(instant: Date, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? 0);
  const asUtc = Date.UTC(read('year'), read('month') - 1, read('day'), read('hour'), read('minute'), read('second'));
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}
