import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { BalanceReading, Reading } from '../gauges/types';
import { clamp } from '../lib/clamp';
import type { SourceDefinition, SourceSchema } from './registry';

export const OPENROUTER_SOURCE_ID = 'openrouter';

export const OPENROUTER_INTERVAL_MS = 15 * 60_000;

export const OPENROUTER_API_KEY = 'OPENROUTER_API_KEY';

export const OPENROUTER_CREDITS_URL = 'https://openrouter.ai/api/v1/credits';

export interface OpenRouterBalance {
  readonly balance: number;
  readonly topUp: number;
  readonly resetsAt: Date | null;
}

export const openRouterBalanceSchema: SourceSchema = z.object({
  balance: z.number(),
  topUp: z.number(),
  resetsAt: z.date().nullable(),
});

const openRouterCreditsSchema = z.object({
  data: z.object({
    total_credits: z.number(),
    total_usage: z.number(),
    grant_credits: z.number().nullable().optional(),
    grant_usage: z.number().nullable().optional(),
  }),
});

export function parseOpenRouterCredits(raw: unknown): OpenRouterBalance {
  const { data } = openRouterCreditsSchema.parse(raw);
  const grantCredits = data.grant_credits ?? 0;
  const grantUsage = data.grant_usage ?? 0;
  const topUp = data.total_credits + grantCredits;
  const remaining = data.total_credits - data.total_usage + grantCredits - grantUsage;
  return {
    balance: clamp(remaining, 0, topUp),
    topUp,
    resetsAt: null,
  };
}

export function openRouterReadings(value: unknown, at: Date): readonly Reading[] {
  if (!isOpenRouterBalance(value)) {
    return [];
  }
  const reading: BalanceReading = {
    kind: 'balance',
    provider: OPENROUTER_SOURCE_ID,
    window: 'balance',
    label: 'Balance',
    at,
    balance: value.balance,
    topUp: value.topUp,
    resetsAt: value.resetsAt,
  };
  return [reading];
}

export function isOpenRouterBalance(value: unknown): value is OpenRouterBalance {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const balance = value as Partial<OpenRouterBalance>;
  return (
    typeof balance.balance === 'number' &&
    Number.isFinite(balance.balance) &&
    typeof balance.topUp === 'number' &&
    Number.isFinite(balance.topUp) &&
    (balance.resetsAt === null ||
      balance.resetsAt === undefined ||
      balance.resetsAt instanceof Date)
  );
}

export type OpenRouterFetcher = (
  context: SourceFetchContext,
) => Promise<OpenRouterBalance>;

export function createOpenRouterFetcher(
  options: {
    readonly apiKey?: string;
    readonly fetchImpl?: typeof globalThis.fetch;
  } = {},
): OpenRouterFetcher {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  return async ({ signal }) => {
    const apiKey = options.apiKey;
    if (apiKey === undefined || apiKey === '') {
      throw new Error(
        `OpenRouter is not configured: set ${OPENROUTER_API_KEY} in Doppler`,
      );
    }
    const response = await fetchImpl(OPENROUTER_CREDITS_URL, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal,
    });
    if (!response.ok) {
      throw new Error(`openrouter responded ${response.status}`);
    }
    return parseOpenRouterCredits(await response.json());
  };
}

export const openRouterSource: SourceDefinition = {
  id: OPENROUTER_SOURCE_ID,
  intervalMs: OPENROUTER_INTERVAL_MS,
  credentials: [OPENROUTER_API_KEY],
  schema: openRouterBalanceSchema,
  readings: openRouterReadings,
};
