/**
 * The OpenRouter per-model activity source and its widget (web/SPEC.md → v1
 * sources and widgets → AI gauges; ticket #85).
 *
 * Two deterministic, offline seams:
 * - the **source fetcher**, with `fetch` injected, turns a *recorded*
 *   `GET /api/v1/activity` response (the fixture under `test/fixtures/`) into
 *   per-model totals, shares and daily series, which the device then renders;
 * - the **golden frame**, which renders the models layout for a busy week, a
 *   quiet week and a missing management key.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { render, widgetFor, type WidgetData } from '../src/rendering';
import { openRouterModelsLayout } from '../src/rendering/layouts/openrouter-models';
import { DEFAULT_SETTINGS } from '../src/settings/settings';
import {
  createOpenRouterActivityFetcher,
  isOpenRouterActivity,
  openRouterActivitySource,
  OPENROUTER_ACTIVITY_INTERVAL_MS,
  OPENROUTER_ACTIVITY_SOURCE_ID,
  OPENROUTER_ACTIVITY_URL,
  OPENROUTER_MANAGEMENT_KEY,
  type OpenRouterActivity,
} from '../src/sources/openrouter-activity';
import { createSourceRegistry } from '../src/sources/registry';
import { listSourceStatuses } from '../src/sources/status';
import { createApiHarness, type ApiHarness } from './api-harness';
import { expectGoldenFrame } from './golden-frame';

/** The instant the source runs at: Friday 2026-12-18, the day after the data. */
const NOW = new Date('2026-12-18T00:00:00.000Z');

/** The week the fixture's last days fall in (Mon 2026-12-14). */
const WEEK_START = '2026-12-14';

const open: ApiHarness[] = [];

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

async function loadFixture(name = 'openrouter-activity'): Promise<{
  data: Record<string, unknown>[];
}> {
  const path = fileURLToPath(new URL(`./fixtures/${name}.json`, import.meta.url));
  return JSON.parse(await readFile(path, 'utf8')) as {
    data: Record<string, unknown>[];
  };
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

/** The aggregated value a recorded fixture becomes, through the fetcher seam. */
async function activityFrom(
  fixture: { data: Record<string, unknown>[] },
): Promise<OpenRouterActivity> {
  const fetcher = createOpenRouterActivityFetcher({
    managementKey: 'mk-test',
    fetchImpl: async () => jsonResponse(fixture),
  });
  return fetcher({ now: NOW, settings: DEFAULT_SETTINGS });
}

describe('parsing a recorded /activity response', () => {
  it('accepts the live API date shape (YYYY-MM-DD 00:00:00) as a UTC day', async () => {
    const fixture = await loadFixture();
    const live = {
      data: fixture.data.map((row) => ({ ...row, date: `${String(row.date)} 00:00:00` })),
    };
    expect(await activityFrom(live)).toEqual(await activityFrom(fixture));
  });

  it('turns 30 days of rows into per-model totals and a daily series', async () => {
    const activity = await activityFrom(await loadFixture());

    // The window is the last 30 completed UTC days, today excluded.
    expect(activity.days[0]).toBe('2026-11-18');
    expect(activity.days[activity.days.length - 1]).toBe('2026-12-17');
    expect(activity.days).toHaveLength(30);
    expect(activity.weekStart).toBe(WEEK_START);

    const google = activity.models.find((m) => m.model === 'google/gemini-4-neon');
    expect(google).toBeDefined();
    // Constant 2.10 USD/day: 4 days this week and the whole 30-day window.
    expect(google?.spendThisWeek).toBe(8.4);
    expect(google?.spend).toBe(63);
    expect(google?.daily).toHaveLength(30);
    expect(google?.share).toBeCloseTo(8.4 / 31.4655, 5);
    expect(google?.requests).toBeGreaterThan(0);

    // Every model's daily series is ascending and sums to its window spend.
    for (const model of activity.models) {
      const dates = model.daily.map((day) => day.date);
      expect([...dates].sort()).toEqual(dates);
      const sum = model.daily.reduce((total, day) => total + day.usage, 0);
      expect(sum).toBeCloseTo(model.spend, 4);
    }
  });

  it("keeps each model's spend for this week and for the last 7 days", async () => {
    const activity = await activityFrom(await loadFixture());
    const deepseek = activity.models.find(
      (m) => m.model === 'deepseek/deepseek-v4-flash',
    );

    // 1.80/day: Mon–Thu this week is 7.20; the trailing 7 days (11th–17th) 12.60.
    expect(deepseek?.spendThisWeek).toBe(7.2);
    expect(deepseek?.spendLast7Days).toBe(12.6);
    // The shares are of this week's total, and they add back up to it.
    const shares = activity.models.reduce((sum, model) => sum + model.share, 0);
    expect(shares).toBeCloseTo(1, 5);
  });

  it('ranks the top models by this week’s spend', async () => {
    const activity = await activityFrom(await loadFixture());

    expect(activity.models.slice(0, 3).map((m) => m.model)).toEqual([
      'google/gemini-4-neon',
      'deepseek/deepseek-v4-flash',
      'moonshotai/kimi-k3.1-pro',
    ]);
    // Sorted descending by this week's spend.
    const weeks = activity.models.map((m) => m.spendThisWeek);
    expect([...weeks].sort((a, b) => b - a)).toEqual(weeks);
  });

  it('reads the management key from the request and fails clearly when it is absent', async () => {
    const seen: { url: string; authorization: string | null }[] = [];
    const fetcher = createOpenRouterActivityFetcher({
      managementKey: 'mk-secret',
      fetchImpl: async (input, init) => {
        seen.push({
          url: String(input),
          authorization: new Headers(init?.headers).get('authorization'),
        });
        return jsonResponse(await loadFixture());
      },
    });

    await fetcher({ now: NOW, settings: DEFAULT_SETTINGS });
    expect(seen[0]?.url).toBe(OPENROUTER_ACTIVITY_URL);
    expect(seen[0]?.authorization).toBe('Bearer mk-secret');

    const unconfigured = createOpenRouterActivityFetcher({ managementKey: undefined });
    await expect(
      unconfigured({ now: NOW, settings: DEFAULT_SETTINGS }),
    ).rejects.toThrow(/OPENROUTER_MANAGEMENT_KEY/);
  });
});

describe('the OpenRouter activity source in the registry', () => {
  it('is the openrouter-activity source: hourly, needing the management key', () => {
    expect(openRouterActivitySource.id).toBe(OPENROUTER_ACTIVITY_SOURCE_ID);
    expect(openRouterActivitySource.intervalMs).toBe(OPENROUTER_ACTIVITY_INTERVAL_MS);
    expect(openRouterActivitySource.intervalMs).toBe(60 * 60_000);
    expect(openRouterActivitySource.credentials).toContain(
      OPENROUTER_MANAGEMENT_KEY,
    );
  });
});

describe('the activity source through the server', () => {
  it('records the aggregated value on the cron tick and reaches the device next poll', async () => {
    const api = await createApiHarness({
      now: NOW,
      sources: [openRouterActivitySource],
    });
    open.push(api);
    api.fetchers.value(OPENROUTER_ACTIVITY_SOURCE_ID, await activityFrom(await loadFixture()));
    api.frameInputs.set({ layout: openRouterModelsLayout });

    const first = await api.device().getFrame();
    expect(first.status).toBe(200);

    const run = await api.runCron();
    expect(run.status).toBe(200);
    expect(run.body?.results).toEqual([
      { id: OPENROUTER_ACTIVITY_SOURCE_ID, status: 'fetched' },
    ]);

    const [status] = await api.sourceStatuses();
    expect(isOpenRouterActivity(status?.sample)).toBe(true);
    const stored = status?.sample as OpenRouterActivity;
    expect(stored.models[0]?.model).toBe('google/gemini-4-neon');

    // A new value is a new frame input, so the next poll is not a 304.
    const second = await api.device().getFrame({ ifNoneMatch: first.etag! });
    expect(second.status).toBe(200);
    expect(second.etag).not.toBe(first.etag);
  });

  it('changes the frame when the next day’s data arrives', async () => {
    const api = await createApiHarness({
      now: NOW,
      sources: [openRouterActivitySource],
    });
    open.push(api);

    const fixture = await loadFixture();
    let payload = fixture;
    api.fetchers.set(
      OPENROUTER_ACTIVITY_SOURCE_ID,
      createOpenRouterActivityFetcher({
        managementKey: 'mk-test',
        fetchImpl: async () => jsonResponse(payload),
      }),
    );
    api.frameInputs.set({ layout: openRouterModelsLayout });

    await api.runCron();
    const first = await api.device().getFrame();
    expect(first.status).toBe(200);
    expect(
      (await api.sourceStatuses())[0]?.sample as OpenRouterActivity,
    ).toMatchObject({ totalThisWeek: 31.4655 });

    // The following day the endpoint reports the day just completed.
    api.clock.advance(24 * 60 * 60_000);
    payload = {
      data: [
        ...fixture.data,
        {
          date: '2026-12-18',
          model: 'google/gemini-4-neon',
          provider_name: 'Google',
          usage: 5,
          requests: 10,
          prompt_tokens: 9000,
          completion_tokens: 3000,
          reasoning_tokens: 1200,
          cached_tokens: 2000,
        },
      ],
    };

    await api.runCron();
    const next = await api.sourceStatuses();
    const stored = next[0]?.sample as OpenRouterActivity;
    expect(stored.totalThisWeek).toBeCloseTo(36.4655, 4);
    expect(stored.models[0]?.spendThisWeek).toBe(13.4);

    const second = await api.device().getFrame({ ifNoneMatch: first.etag! });
    expect(second.status).toBe(200);
    expect(second.etag).not.toBe(first.etag);
  });

  it('reports the missing management key on the Sources page', async () => {
    const api = await createApiHarness({ sources: [openRouterActivitySource] });
    open.push(api);
    const registry = createSourceRegistry([openRouterActivitySource]);

    const missing = await listSourceStatuses(api.deps.db, registry, {});
    expect(missing[0]?.missingCredentials).toEqual([OPENROUTER_MANAGEMENT_KEY]);

    const present = await listSourceStatuses(api.deps.db, registry, {
      [OPENROUTER_MANAGEMENT_KEY]: 'mk-secret',
    });
    expect(present[0]?.missingCredentials).toEqual([]);
  });
});

/** Hand-built values for the widget's golden frames. */
function spendRow(
  model: string,
  provider: string,
  daily: readonly number[],
): OpenRouterActivity['models'][number] {
  const days = daily.map((usage, index) => ({
    date: new Date(Date.UTC(2026, 10, 28 + index)).toISOString().slice(0, 10),
    usage,
  }));
  const spend = daily.reduce((sum, usage) => sum + usage, 0);
  return {
    model,
    provider,
    spend,
    spendThisWeek: spend,
    spendLast7Days: spend,
    requests: Math.round(spend * 40),
    promptTokens: Math.round(spend * 4000),
    completionTokens: Math.round(spend * 1500),
    reasoningTokens: Math.round(spend * 600),
    cachedTokens: Math.round(spend * 900),
    share: 0,
    daily: days,
  };
}

function activity(models: OpenRouterActivity['models']): OpenRouterActivity {
  const totalThisWeek = models.reduce((sum, model) => sum + model.spendThisWeek, 0);
  return {
    fetchedAt: NOW.toISOString(),
    weekStart: WEEK_START,
    days: models[0]?.daily.map((day) => day.date) ?? [],
    total: totalThisWeek,
    totalThisWeek,
    totalLast7Days: totalThisWeek,
    requests: models.reduce((sum, model) => sum + model.requests, 0),
    models: models.map((model) => ({
      ...model,
      share: totalThisWeek > 0 ? model.spendThisWeek / totalThisWeek : 0,
    })),
  };
}

function frameData(value: unknown): WidgetData {
  return {
    sources: value === null ? {} : { [OPENROUTER_ACTIVITY_SOURCE_ID]: value },
    settings: DEFAULT_SETTINGS,
  };
}

const busyWeek = activity([
  spendRow('google/gemini-4-neon', 'Google', [1.2, 2.4, 1.8, 3.1, 2.2, 2.9, 2.4]),
  spendRow('deepseek/deepseek-v4-flash', 'DeepSeek', [0.8, 1.6, 1.2, 1.9, 1.5, 1.7, 1.4]),
  spendRow('moonshotai/kimi-k3.1-pro', 'Moonshot AI', [0.5, 0.9, 0.7, 1.1, 0.8, 1, 0.6]),
  spendRow('anthropic/claude-sonnet-4.5', 'Anthropic', [0.2, 0.3, 0.25, 0.4, 0.3, 0.35, 0.2]),
  spendRow('x-ai/grok-4.1', 'xAI', [0.1, 0.2, 0.15, 0.25, 0.2, 0.1, 0.18]),
]);

const quietWeek = activity([
  spendRow('openai/gpt-5.1', 'OpenAI', [0, 0.02, 0, 0.05, 0, 0, 0.03]),
  spendRow('mistralai/mistral-large-3', 'Mistral', [0, 0, 0.01, 0, 0.01, 0, 0]),
]);

describe('the openrouter-models widget', () => {
  it('is registered and reads the activity source', () => {
    expect(widgetFor('openrouter-models')).not.toBeNull();
    expect(isOpenRouterActivity(busyWeek)).toBe(true);
    expect(isOpenRouterActivity(null)).toBe(false);
  });

  it('renders a busy week to committed bytes and a reviewable PNG', async () => {
    const frame = await render(openRouterModelsLayout, frameData(busyWeek));

    expect(frame.gray2).toHaveLength(96_000);
    expect(frame.bw1).toHaveLength(48_000);
    await expectGoldenFrame('openrouter-models-busy', frame);
  });

  it('renders a quiet week', async () => {
    const frame = await render(openRouterModelsLayout, frameData(quietWeek));

    await expectGoldenFrame('openrouter-models-quiet', frame);
  });

  it('shows “Add a management key” when there is no activity, never an error', async () => {
    const frame = await render(openRouterModelsLayout, frameData(null));

    await expectGoldenFrame('openrouter-models-missing-key', frame);
  });

  it('renders the same bytes on every run', async () => {
    const first = await render(openRouterModelsLayout, frameData(busyWeek));
    const second = await render(openRouterModelsLayout, frameData(busyWeek));

    expect(second.gray2).toEqual(first.gray2);
    expect(second.bw1).toEqual(first.bw1);
  });
});
