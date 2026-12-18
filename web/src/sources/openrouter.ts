/**
 * The OpenRouter balance source (web/SPEC.md → v1 sources and widgets → AI
 * gauges; ticket #24).
 *
 * OpenRouter's `GET /api/v1/key` reports the key's own credit cap: its `limit`,
 * how much of it is left (`limit_remaining`), and the window it resets in. That
 * is exactly the **balance** the gauge model understands — prepaid credit
 * measured against a weekly budget the owner sets, or against the key's limit —
 * so this source normalises it into the small {@link OpenRouterBalance} the
 * source stores and maps onto a balance reading the model records.
 *
 * The fetch is injected ({@link createOpenRouterFetcher}) and the parse is a
 * pure function of a recorded response, so tests run with no network and no
 * clock. The key comes from Doppler ({@link OPENROUTER_API_KEY}).
 */

import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { BalanceReading, Reading } from '../gauges/types';
import type { SourceDefinition, SourceSchema } from './registry';

/** The source's id, as the registry, fetcher record and gauge key it. */
export const OPENROUTER_SOURCE_ID = 'openrouter';

/** OpenRouter spend moves slowly; a quarter-hour refresh is plenty. */
export const OPENROUTER_INTERVAL_MS = 15 * 60_000;

/** The Doppler secret holding the OpenRouter API key. */
export const OPENROUTER_API_KEY = 'OPENROUTER_API_KEY';

/** The endpoint that describes the calling key. */
export const OPENROUTER_KEY_URL = 'https://openrouter.ai/api/v1/key';

/** The normalised value the source stores: the key's balance, in USD. */
export interface OpenRouterBalance {
  /** Credit remaining on the key (`limit_remaining`). */
  readonly balance: number;
  /** The key's credit cap (`limit`), the gauge's size. */
  readonly topUp: number;
  /** When the key's window resets, or null when it never does. */
  readonly resetsAt: Date | null;
}

/** Validates a normalised value before it is stored (the registry's hook). */
export const openRouterBalanceSchema: SourceSchema = z.object({
  balance: z.number(),
  topUp: z.number(),
  resetsAt: z.date().nullable(),
});

/** The subset of a `GET /api/v1/key` response this source reads. */
const openRouterKeySchema = z.object({
  data: z.object({
    limit: z.number().nullable(),
    limit_remaining: z.number().nullable(),
    usage: z.number(),
    effective_budget: z
      .object({ resets_at: z.string().nullable().optional() })
      .nullable()
      .optional(),
  }),
});

/**
 * Normalises a recorded `GET /api/v1/key` response. The key's `limit` is the
 * gauge's size and its `limit_remaining` is what is left; `usage` is never the
 * balance. An unlimited key (no `limit`) reports nothing to gauge, so this
 * throws with a message the Sources page can show.
 */
export function parseOpenRouterKey(raw: unknown): OpenRouterBalance {
  const { data } = openRouterKeySchema.parse(raw);
  const limit = data.limit;
  const remaining = data.limit_remaining ?? (limit === null ? null : limit - data.usage);
  if (limit === null || remaining === null) {
    throw new Error(
      'the OpenRouter key has no credit limit to gauge (set one at ' +
        'openrouter.ai/settings/keys, or use a management key with /api/v1/credits)',
    );
  }
  return {
    balance: clamp(remaining, 0, limit),
    topUp: limit,
    resetsAt: resetInstant(data.effective_budget ?? null),
  };
}

/** The reset instant a key's effective budget reports, if any. */
function resetInstant(
  budget: { readonly resets_at?: string | null } | null,
): Date | null {
  const text = budget?.resets_at ?? null;
  if (text === null) {
    return null;
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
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
    const response = await fetchImpl(OPENROUTER_KEY_URL, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal,
    });
    if (!response.ok) {
      throw new Error(`openrouter responded ${response.status}`);
    }
    return parseOpenRouterKey(await response.json());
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

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}
