/**
 * The OpenRouter balance source (web/SPEC.md → v1 sources and widgets → AI
 * gauges; ticket #24, follow-up #1).
 *
 * OpenRouter's `GET /api/v1/credits` reports the whole **account**: the credit
 * bought (`total_credits`) and the usage spent (`total_usage`), so the balance
 * is the difference. That is the balance the owner cares about, and it is not
 * one key's `limit` — a fresh key with its own cap would read as if the account
 * held a different amount. An optional grant of extra credit (`grant_credits`
 * less `grant_usage`) is added when present. A prepaid account has no reset of
 * its own, so the balance carries no `resetsAt`; it is measured against the
 * owner's Settings weekly budget, or the last top-up the gauge model infers
 * (web/SPEC.md → Gauges).
 *
 * The fetch is injected ({@link createOpenRouterFetcher}) and the parse is a
 * pure function of a recorded response, so tests run with no network and no
 * clock. The key comes from Doppler ({@link OPENROUTER_API_KEY}); any normal
 * API key works.
 */

import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { BalanceReading, Reading } from '../gauges/types';
import { clamp } from '../lib/clamp';
import type { SourceDefinition, SourceSchema } from './registry';

/** The source's id, as the registry, fetcher record and gauge key it. */
export const OPENROUTER_SOURCE_ID = 'openrouter';

/** OpenRouter spend moves slowly; a quarter-hour refresh is plenty. */
export const OPENROUTER_INTERVAL_MS = 15 * 60_000;

/** The Doppler secret holding the OpenRouter API key. */
export const OPENROUTER_API_KEY = 'OPENROUTER_API_KEY';

/** The endpoint that describes the whole account's credits. */
export const OPENROUTER_CREDITS_URL = 'https://openrouter.ai/api/v1/credits';

/** The normalised value the source stores: the account's balance, in USD. */
export interface OpenRouterBalance {
  /** Credit remaining on the account (credits bought less usage, plus any grant). */
  readonly balance: number;
  /**
   * The account's total credit (`total_credits`, plus any grant), the gauge's
   * size only when the reading history shows no top-up to measure against.
   */
  readonly topUp: number;
  /** A prepaid account has no reset of its own, so this is always null. */
  readonly resetsAt: Date | null;
}

/** Validates a normalised value before it is stored (the registry's hook). */
export const openRouterBalanceSchema: SourceSchema = z.object({
  balance: z.number(),
  topUp: z.number(),
  resetsAt: z.date().nullable(),
});

/** The subset of a `GET /api/v1/credits` response this source reads. */
const openRouterCreditsSchema = z.object({
  data: z.object({
    total_credits: z.number(),
    total_usage: z.number(),
    grant_credits: z.number().nullable().optional(),
    grant_usage: z.number().nullable().optional(),
  }),
});

/**
 * Normalises a recorded `GET /api/v1/credits` response into the account's
 * balance: `total_credits` less `total_usage`, plus any grant. The usage is
 * never the balance, and a prepaid account has no reset, so `resetsAt` is null.
 */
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

/**
 * Maps a stored {@link OpenRouterBalance} onto the balance reading the gauge
 * model records (the source definition's `readings` hook).
 */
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

/** Whether a stored value is an {@link OpenRouterBalance}. */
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

/** An OpenRouter fetcher: the `SourceFetcher` shape, but typed to its value. */
export type OpenRouterFetcher = (
  context: SourceFetchContext,
) => Promise<OpenRouterBalance>;

/**
 * Builds the source's fetcher, with the network injected so tests can drive it
 * from a recorded response. Without a configured key there is nothing to fetch,
 * so it fails with a message the Sources page can show.
 */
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

/** The OpenRouter source, as the registry stores it. */
export const openRouterSource: SourceDefinition = {
  id: OPENROUTER_SOURCE_ID,
  intervalMs: OPENROUTER_INTERVAL_MS,
  credentials: [OPENROUTER_API_KEY],
  schema: openRouterBalanceSchema,
  readings: openRouterReadings,
};
