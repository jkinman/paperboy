/**
 * The OpenRouter per-model activity source (web/SPEC.md → v1 sources and
 * widgets → AI gauges; ticket #85).
 *
 * OpenRouter's `GET /api/v1/activity` reports usage grouped by endpoint for the
 * last 30 completed UTC days: one row per `{date, model, provider_name, usage,
 * requests, tokens…}`. Only a **management key** may read it (a normal key gets
 * `403`), and the whole account's spend is visible, so it is the one source that
 * can say *which models* the money went to.
 *
 * This module is the whole feature's data half: it fetches the rows and folds
 * them into a small, deterministic {@link OpenRouterActivity} — per-model spend
 * this week and over the trailing window, requests and tokens, each model's
 * share of this week's spend and a daily series — which the widget and the
 * Sources page render with no further aggregation. The fetch is injected
 * ({@link createOpenRouterActivityFetcher}) and the fold is a pure function of
 * the rows and the tick's instant, so tests run with no network and no clock.
 *
 * The window is bucketed by UTC day (the rows' own `date`), and "this week" is
 * the calendar week starting **Monday 00:00 UTC**, so a model's weekly spend
 * follows the same Monday boundary as the gauge budgets.
 */

import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { SourceDefinition, SourceSchema } from './registry';

/** The source's id, as the registry, fetcher record and widget data key it. */
export const OPENROUTER_ACTIVITY_SOURCE_ID = 'openrouter-activity';

/** The Doppler secret holding the OpenRouter management key. */
export const OPENROUTER_MANAGEMENT_KEY = 'OPENROUTER_MANAGEMENT_KEY';

/** The endpoint that reports the account's activity, per model and day. */
export const OPENROUTER_ACTIVITY_URL = 'https://openrouter.ai/api/v1/activity';

/** Activity only changes once a day, so an hourly refresh is plenty. */
export const OPENROUTER_ACTIVITY_INTERVAL_MS = 60 * 60_000;

/** One day of one model's spend. */
export interface OpenRouterDaySpend {
  /** The UTC day, `YYYY-MM-DD`. */
  readonly date: string;
  /** That day's spend, in USD. */
  readonly usage: number;
}

/** One model's activity over the fetched window. */
export interface OpenRouterModelActivity {
  /** The model slug, e.g. `google/gemini-4-neon`. */
  readonly model: string;
  /** The provider that served most of the model's spend. */
  readonly provider: string;
  /** Spend over the whole window, USD. */
  readonly spend: number;
  /** Spend in the current calendar week (since Monday 00:00 UTC), USD. */
  readonly spendThisWeek: number;
  /** Spend over the trailing seven days, USD. */
  readonly spendLast7Days: number;
  /** Requests over the whole window. */
  readonly requests: number;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly reasoningTokens: number;
  readonly cachedTokens: number;
  /** The model's share of this week's spend, 0…1. */
  readonly share: number;
  /** Daily spend across the window, ascending by date. */
  readonly daily: readonly OpenRouterDaySpend[];
}

/** The value the source stores, and the widget and Sources page render. */
export interface OpenRouterActivity {
  /** When the aggregate was computed, as an ISO instant. */
  readonly fetchedAt: string;
  /** The current week's Monday, `YYYY-MM-DD` (UTC). */
  readonly weekStart: string;
  /** Every day the rows covered, ascending. */
  readonly days: readonly string[];
  /** Spend over the whole window, USD. */
  readonly total: number;
  /** Spend this week, USD. */
  readonly totalThisWeek: number;
  /** Spend over the trailing seven days, USD. */
  readonly totalLast7Days: number;
  /** Requests over the whole window. */
  readonly requests: number;
  /** Per model, sorted by this week's spend descending, then by model. */
  readonly models: readonly OpenRouterModelActivity[];
}

/** One row of the `GET /api/v1/activity` response this source reads. */
const activityRowSchema = z.object({
  // The live API sends `YYYY-MM-DD 00:00:00`; keep only the UTC day.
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

/** The response envelope: `{ data: [...] }`. */
const activityResponseSchema = z.object({
  data: z.array(activityRowSchema),
});

/** A validated activity row. */
type ActivityRow = z.infer<typeof activityRowSchema>;

/** Validates a normalised value before it is stored (the registry's hook). */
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

/**
 * Folds a validated `GET /api/v1/activity` response into the stored value: one
 * row per model with its weekly and trailing spend, requests and tokens, its
 * share of this week's total and a daily series. `now` fixes the week's Monday
 * and the trailing seven days, so the fold is a pure function of its inputs.
 */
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

/** A model's running totals while the rows are folded. */
interface ModelAccumulator {
  model: string;
  /** Spend per provider, to pick the one that served most of it. */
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

/** One accumulator as the stored per-model activity, with its weekly share. */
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

/** The provider with the most spend for a model. */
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

/** Whether a stored value is an {@link OpenRouterActivity} the widget can draw. */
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

/** An OpenRouter activity fetcher: the `SourceFetcher` shape, typed to its value. */
export type OpenRouterActivityFetcher = (
  context: SourceFetchContext,
) => Promise<OpenRouterActivity>;

/**
 * Builds the source's fetcher, with the network injected so tests can drive it
 * from a recorded response. Without a configured management key there is nothing
 * to fetch, so it fails with a message the Sources page can show.
 */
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

/** The OpenRouter activity source, as the registry stores it. */
export const openRouterActivitySource: SourceDefinition = {
  id: OPENROUTER_ACTIVITY_SOURCE_ID,
  intervalMs: OPENROUTER_ACTIVITY_INTERVAL_MS,
  credentials: [OPENROUTER_MANAGEMENT_KEY],
  schema: openRouterActivitySchema,
};

/** The UTC calendar date of `instant`, `YYYY-MM-DD`. */
function utcDate(instant: Date): string {
  return instant.toISOString().slice(0, 10);
}

/** Shifts a `YYYY-MM-DD` date by whole days. */
function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year!, month! - 1, day! + days))
    .toISOString()
    .slice(0, 10);
}

/** The Monday of the week `date` (a `YYYY-MM-DD` UTC day) falls in. */
function mondayOf(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = new Date(Date.UTC(year!, month! - 1, day!)).getUTCDay();
  return shiftDate(date, -((weekday + 6) % 7));
}

/** Rounds a USD amount to four places, absorbing floating-point noise. */
function round(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
