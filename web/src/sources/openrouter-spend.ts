import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { SourceDefinition, SourceSchema } from './registry';

export const OPENROUTER_SPEND_SOURCE_ID = 'openrouter-spend';

export const OPENROUTER_SPEND_INTERVAL_MS = 5 * 60_000;

export const OPENROUTER_KEYS_URL = 'https://openrouter.ai/api/v1/keys';

const MANAGEMENT_KEY = 'OPENROUTER_MANAGEMENT_KEY';

const PAGE_SIZE = 100;

const MAX_PAGES = 20;

export interface OpenRouterSpend {
  readonly today: number;
  readonly week: number;
  readonly month: number;
  readonly keys: number;
}

export const openRouterSpendSchema: SourceSchema = z.object({
  today: z.number(),
  week: z.number(),
  month: z.number(),
  keys: z.number(),
});

const keySchema = z.object({
  usage_daily: z.number().nullable().optional(),
  usage_weekly: z.number().nullable().optional(),
  usage_monthly: z.number().nullable().optional(),
});

const keysResponseSchema = z.object({ data: z.array(keySchema) });

export function sumOpenRouterKeys(raw: readonly unknown[]): OpenRouterSpend {
  let today = 0;
  let week = 0;
  let month = 0;
  for (const entry of raw) {
    const key = keySchema.parse(entry);
    today += key.usage_daily ?? 0;
    week += key.usage_weekly ?? 0;
    month += key.usage_monthly ?? 0;
  }
  return { today, week, month, keys: raw.length };
}

export function isOpenRouterSpend(value: unknown): value is OpenRouterSpend {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const spend = value as Partial<OpenRouterSpend>;
  return (
    typeof spend.today === 'number' &&
    typeof spend.week === 'number' &&
    typeof spend.month === 'number'
  );
}

export type OpenRouterSpendFetcher = (
  context: SourceFetchContext,
) => Promise<OpenRouterSpend>;

export function createOpenRouterSpendFetcher(options: {
  readonly managementKey?: string;
  readonly fetchImpl?: typeof globalThis.fetch;
}): OpenRouterSpendFetcher {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  return async ({ signal }) => {
    const managementKey = options.managementKey;
    if (managementKey === undefined || managementKey === '') {
      throw new Error(
        `OpenRouter spend is not configured: set ${MANAGEMENT_KEY} in Doppler`,
      );
    }
    const keys: unknown[] = [];
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const url = `${OPENROUTER_KEYS_URL}?offset=${page * PAGE_SIZE}`;
      const response = await fetchImpl(url, {
        headers: { authorization: `Bearer ${managementKey}` },
        signal,
      });
      if (!response.ok) {
        throw new Error(`openrouter keys responded ${response.status}`);
      }
      const { data } = keysResponseSchema.parse(await response.json());
      keys.push(...data);
      if (data.length < PAGE_SIZE) {
        break;
      }
    }
    return sumOpenRouterKeys(keys);
  };
}

export const openRouterSpendSource: SourceDefinition = {
  id: OPENROUTER_SPEND_SOURCE_ID,
  intervalMs: OPENROUTER_SPEND_INTERVAL_MS,
  credentials: [MANAGEMENT_KEY],
  schema: openRouterSpendSchema,
};
