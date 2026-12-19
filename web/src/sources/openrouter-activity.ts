import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { SourceDefinition, SourceSchema } from './registry';

export const OPENROUTER_ACTIVITY_SOURCE_ID = 'openrouter-activity';

export const OPENROUTER_MANAGEMENT_KEY = 'OPENROUTER_MANAGEMENT_KEY';

export const OPENROUTER_ACTIVITY_URL = 'https://openrouter.ai/api/v1/activity';

export const OPENROUTER_ACTIVITY_INTERVAL_MS = 60 * 60_000;

export interface OpenRouterDaySpend {
  readonly date: string;
  readonly usage: number;
}

export interface OpenRouterModelActivity {
  readonly model: string;
  readonly provider: string;
  readonly spend: number;
  readonly spendThisWeek: number;
  readonly spendLast7Days: number;
  readonly requests: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly reasoningTokens: number;
  readonly cachedTokens: number;
  readonly share: number;
  readonly daily: readonly OpenRouterDaySpend[];
}

export interface OpenRouterActivity {
  readonly fetchedAt: string;
  readonly weekStart: string;
  readonly days: readonly string[];
  readonly total: number;
  readonly totalThisWeek: number;
  readonly totalLast7Days: number;
  readonly requests: number;
  readonly models: readonly OpenRouterModelActivity[];
}

const activityRowSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)?$/)
    .transform((date) => date.slice(0, 10)),
  model: z.string().min(1),
  provider_name: z.string().min(1),
  usage: z.number(),
  requests: z.number(),
  prompt_tokens: z.number().nonnegative().optional().default(0),
  completion_tokens: z.number().nonnegative().optional().default(0),
  reasoning_tokens: z.number().nonnegative().optional().default(0),
  cached_tokens: z.number().nonnegative().optional().default(0),
});

const activityResponseSchema = z.object({
  data: z.array(activityRowSchema),
});

type ActivityRow = z.infer<typeof activityRowSchema>;

export const openRouterActivitySchema: SourceSchema = z.object({
  fetchedAt: z.string(),
  weekStart: z.string(),
  days: z.array(z.string()),
  total: z.number(),
  totalThisWeek: z.number(),
  totalLast7Days: z.number(),
  requests: z.number(),
  models: z.array(
    z.object({
      model: z.string(),
      provider: z.string(),
      spend: z.number(),
      spendThisWeek: z.number(),
      spendLast7Days: z.number(),
      requests: z.number(),
      promptTokens: z.number(),
      completionTokens: z.number(),
      reasoningTokens: z.number(),
      cachedTokens: z.number(),
      share: z.number(),
      daily: z.array(z.object({ date: z.string(), usage: z.number() })),
    }),
  ),
});

export function aggregateOpenRouterActivity(
  raw: unknown,
  now: Date,
): OpenRouterActivity {
  const { data: rows } = activityResponseSchema.parse(raw);
  const today = utcDate(now);
  const weekStart = mondayOf(today);
  const last7Start = shiftDate(today, -7);

  const days = new Set<string>();
  let total = 0;
  let totalThisWeek = 0;
  let totalLast7Days = 0;
  let requests = 0;

  const byModel = new Map<string, ModelAccumulator>();

  for (const row of rows) {
    days.add(row.date);
    const inWeek = row.date >= weekStart;
    const inLast7 = row.date >= last7Start && row.date < today;

    total += row.usage;
    requests += row.requests;
    if (inWeek) {
      totalThisWeek += row.usage;
    }
    if (inLast7) {
      totalLast7Days += row.usage;
    }

    let model = byModel.get(row.model);
    if (model === undefined) {
      model = {
        model: row.model,
        providerSpend: new Map(),
        spend: 0,
        spendThisWeek: 0,
        spendLast7Days: 0,
        requests: 0,
        promptTokens: 0,
        completionTokens: 0,
        reasoningTokens: 0,
        cachedTokens: 0,
        daily: new Map(),
      };
      byModel.set(row.model, model);
    }
    foldRow(model, row, { inWeek, inLast7 });
  }

  const models = [...byModel.values()]
    .map((model) => toModelActivity(model, totalThisWeek))
    .sort(
      (a, b) =>
        b.spendThisWeek - a.spendThisWeek || a.model.localeCompare(b.model),
    );

  return {
    fetchedAt: now.toISOString(),
    weekStart,
    days: [...days].sort((a, b) => (a < b ? -1 : 1)),
    total: round(total),
    totalThisWeek: round(totalThisWeek),
    totalLast7Days: round(totalLast7Days),
    requests,
    models,
  };
}

interface ModelAccumulator {
  model: string;
  readonly providerSpend: Map<string, number>;
  spend: number;
  spendThisWeek: number;
  spendLast7Days: number;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  cachedTokens: number;
  readonly daily: Map<string, number>;
}

function foldRow(
  model: ModelAccumulator,
  row: ActivityRow,
  windows: { readonly inWeek: boolean; readonly inLast7: boolean },
): void {
  model.spend += row.usage;
  model.requests += row.requests;
  model.promptTokens += row.prompt_tokens;
  model.completionTokens += row.completion_tokens;
  model.reasoningTokens += row.reasoning_tokens;
  model.cachedTokens += row.cached_tokens;
  if (windows.inWeek) {
    model.spendThisWeek += row.usage;
  }
  if (windows.inLast7) {
    model.spendLast7Days += row.usage;
  }
  model.providerSpend.set(
    row.provider_name,
    (model.providerSpend.get(row.provider_name) ?? 0) + row.usage,
  );
  model.daily.set(row.date, (model.daily.get(row.date) ?? 0) + row.usage);
}

function toModelActivity(
  model: ModelAccumulator,
  totalThisWeek: number,
): OpenRouterModelActivity {
  return {
    model: model.model,
    provider: topProvider(model.providerSpend),
    spend: round(model.spend),
    spendThisWeek: round(model.spendThisWeek),
    spendLast7Days: round(model.spendLast7Days),
    requests: model.requests,
    promptTokens: model.promptTokens,
    completionTokens: model.completionTokens,
    reasoningTokens: model.reasoningTokens,
    cachedTokens: model.cachedTokens,
    share: totalThisWeek > 0 ? model.spendThisWeek / totalThisWeek : 0,
    daily: [...model.daily.entries()]
      .map(([date, usage]) => ({ date, usage: round(usage) }))
      .sort((a, b) => (a.date < b.date ? -1 : 1)),
  };
}

function topProvider(spend: Map<string, number>): string {
  let best = '';
  let bestSpend = -1;
  for (const [provider, amount] of spend) {
    if (amount > bestSpend) {
      best = provider;
      bestSpend = amount;
    }
  }
  return best;
}

export function isOpenRouterActivity(
  value: unknown,
): value is OpenRouterActivity {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const activity = value as Partial<OpenRouterActivity>;
  return (
    typeof activity.totalThisWeek === 'number' &&
    typeof activity.total === 'number' &&
    typeof activity.weekStart === 'string' &&
    Array.isArray(activity.days) &&
    Array.isArray(activity.models) &&
    activity.models.every(
      (model) =>
        typeof model === 'object' &&
        model !== null &&
        typeof (model as OpenRouterModelActivity).model === 'string' &&
        typeof (model as OpenRouterModelActivity).spendThisWeek === 'number' &&
        Array.isArray((model as OpenRouterModelActivity).daily),
    )
  );
}

export type OpenRouterActivityFetcher = (
  context: SourceFetchContext,
) => Promise<OpenRouterActivity>;

export function createOpenRouterActivityFetcher(options: {
  readonly managementKey?: string;
  readonly fetchImpl?: typeof globalThis.fetch;
}): OpenRouterActivityFetcher {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  return async ({ signal, now }) => {
    const managementKey = options.managementKey;
    if (managementKey === undefined || managementKey === '') {
      throw new Error(
        'OpenRouter per-model usage is not configured: set ' +
          `${OPENROUTER_MANAGEMENT_KEY} in Doppler`,
      );
    }
    const response = await fetchImpl(OPENROUTER_ACTIVITY_URL, {
      headers: { authorization: `Bearer ${managementKey}` },
      signal,
    });
    if (!response.ok) {
      throw new Error(`openrouter activity responded ${response.status}`);
    }
    return aggregateOpenRouterActivity(await response.json(), now);
  };
}

export const openRouterActivitySource: SourceDefinition = {
  id: OPENROUTER_ACTIVITY_SOURCE_ID,
  intervalMs: OPENROUTER_ACTIVITY_INTERVAL_MS,
  credentials: [OPENROUTER_MANAGEMENT_KEY],
  schema: openRouterActivitySchema,
};

function utcDate(instant: Date): string {
  return instant.toISOString().slice(0, 10);
}

function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + days))
    .toISOString()
    .slice(0, 10);
}

function mondayOf(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(year!, month! - 1, day!)).getUTCDay();
  return shiftDate(date, -((weekday + 6) % 7));
}

function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
