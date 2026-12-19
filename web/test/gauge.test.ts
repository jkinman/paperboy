/**
 * The OpenRouter balance source and the gas-gauge widget (web/SPEC.md → v1
 * sources and widgets → AI gauges; ticket #24).
 *
 * Two deterministic, offline seams:
 * - the **source fetcher**, with `fetch` injected, parses a *recorded*
 *   `GET /api/v1/credits` response (the fixture under `test/fixtures/`) into the
 *   whole account's balance reading the gauge model stores, which the device
 *   then renders;
 * - the **golden frame**, which renders the gauge layout for a healthy week, a
 *   week projected to run out before its reset, and a week with a shorter
 *   secondary window.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import { computeGauge, type Gauge, type Reading } from '../src/gauges';
import {
  render,
  gaugesFrom,
  percentLeft,
  primaryGauge,
  projectionLine,
  secondaryGauge,
  widgetFor,
  type WidgetData,
} from '../src/rendering';
import { gaugesLayout } from '../src/rendering/layouts/gauges';
import { DEFAULT_SETTINGS } from '../src/settings/settings';
import {
  createOpenRouterFetcher,
  openRouterReadings,
  openRouterSource,
  OPENROUTER_SOURCE_ID,
  parseOpenRouterCredits,
} from '../src/sources/openrouter';
import { createApiHarness, type ApiHarness } from './api-harness';
import { expectGoldenFrame } from './golden-frame';

const AT = new Date('2026-12-18T12:00:00.000Z');

const open: ApiHarness[] = [];

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

async function loadFixture(): Promise<unknown> {
  const path = fileURLToPath(new URL('./fixtures/openrouter-credits.json', import.meta.url));
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('parsing a recorded OpenRouter credits response', () => {
  it('reads the whole account balance, never its usage', async () => {
    const balance = parseOpenRouterCredits(await loadFixture());

    // `total_credits` (610) less `total_usage` (532.909090099) is what the
    // account has left. The usage is never shown, and the account's total
    // credit is the gauge's fallback size. Prepaid credit has no reset.
    expect(balance.balance).toBeCloseTo(77.090909901, 9);
    expect(balance.topUp).toBe(610);
    expect(balance.resetsAt).toBeNull();
  });

  it('adds an optional grant to the balance and its size', () => {
    const balance = parseOpenRouterCredits({
      data: {
        total_credits: 100,
        total_usage: 60,
        grant_credits: 5,
        grant_usage: 2,
      },
    });

    // 100 - 60 + (5 - 2) = 43, measured against 105 of credit made available.
    expect(balance.balance).toBe(43);
    expect(balance.topUp).toBe(105);
  });

  it('rejects a response that is not a credits description', () => {
    expect(() =>
      parseOpenRouterCredits({ error: { code: 401, message: 'No auth credentials found' } }),
    ).toThrow();
  });
});

describe('the OpenRouter source through the server', () => {
  it('names the Doppler credential it needs and refreshes on an interval', () => {
    expect(openRouterSource.id).toBe(OPENROUTER_SOURCE_ID);
    expect(openRouterSource.intervalMs).toBe(15 * 60_000);
    expect(openRouterSource.credentials).toContain('OPENROUTER_API_KEY');
  });

  it('records the account balance on the cron tick, and the gauge reaches the device next poll', async () => {
    const api = await createApiHarness({
      now: AT,
      sources: [openRouterSource],
    });
    open.push(api);
    api.fetchers.set(
      OPENROUTER_SOURCE_ID,
      createOpenRouterFetcher({
        apiKey: 'test-key',
        fetchImpl: async () => jsonResponse(await loadFixture()),
      }),
    );

    const first = await api.device().getFrame();
    expect(first.status).toBe(200);

    const run = await api.runCron();
    expect(run.status).toBe(200);
    expect(run.body?.results).toEqual([{ id: OPENROUTER_SOURCE_ID, status: 'fetched' }]);

    const balance = (await api.gauges.read()).find(
      (gauge) => gauge.id === 'openrouter.balance',
    );
    // The whole account: 610 - 532.909090099, with no reset of its own.
    expect(balance?.remaining).toBeCloseTo(77.090909901, 9);
    expect(balance?.resetsAt).toBeNull();
    // No budget and no history yet, so the account's total credits is the size.
    expect(balance?.capacity).toBe(610);

    // A new reading is a new frame input, so the next poll is not a 304.
    const second = await api.device().getFrame({ ifNoneMatch: first.etag! });
    expect(second.status).toBe(200);
    expect(second.etag).not.toBe(first.etag);
  });

  it('measures the account against the Settings weekly budget when one is set', async () => {
    const api = await createApiHarness({
      now: AT,
      sources: [openRouterSource],
    });
    open.push(api);
    await api.settings.write({ budgets: { openrouter: 100 } });
    api.fetchers.set(
      OPENROUTER_SOURCE_ID,
      createOpenRouterFetcher({
        apiKey: 'test-key',
        fetchImpl: async () => jsonResponse(await loadFixture()),
      }),
    );

    await api.runCron();

    const balance = (await api.gauges.read()).find(
      (gauge) => gauge.id === 'openrouter.balance',
    );
    expect(balance?.capacity).toBe(100);
    expect(balance?.remaining).toBeCloseTo(77.090909901, 9);
    // A budget makes the balance reset on Monday, like an allowance.
    expect(balance?.resetsAt?.toISOString()).toBe('2026-12-21T00:00:00.000Z');
  });

  it('measures the account against the last top-up the history shows', () => {
    // The account rises from 10 to 25 when the owner tops up, so the gauge is
    // sized to the 25 after that rise, not the account's 620 total credit.
    const readings = [
      ...openRouterReadings(
        parseOpenRouterCredits({ data: { total_credits: 600, total_usage: 590 } }),
        new Date('2026-12-01T00:00:00.000Z'),
      ),
      ...openRouterReadings(
        parseOpenRouterCredits({ data: { total_credits: 620, total_usage: 595 } }),
        new Date('2026-12-15T00:00:00.000Z'),
      ),
    ];

    const gauge = computeGauge(readings, { now: AT, timezone: 'UTC' });
    expect(gauge?.capacity).toBe(25);
    expect(gauge?.remaining).toBe(25);
    expect(gauge?.resetsAt).toBeNull();
  });

  it('reports a clear error when the key is not configured', async () => {
    const fetcher = createOpenRouterFetcher({
      apiKey: undefined,
      fetchImpl: async () => {
        throw new Error('the network must not be reached without a key');
      },
    });

    await expect(fetcher({ settings: DEFAULT_SETTINGS, now: AT })).rejects.toThrow(
      /OPENROUTER_API_KEY/,
    );
  });
});

/** A prepaid account balance reading (OpenRouter's shape: no reset of its own). */
function balance(at: string, remaining: number): Reading {
  return {
    kind: 'balance',
    provider: 'openrouter',
    window: 'balance',
    label: 'Balance',
    at: new Date(at),
    balance: remaining,
    topUp: 50,
    resetsAt: null,
  };
}

/** A weekly/annual allowance reading (Claude's shape). */
function allowance(
  at: string,
  used: number,
  overrides: { readonly window?: string; readonly label?: string; readonly resetsAt?: string } = {},
): Reading {
  return {
    kind: 'allowance',
    provider: 'anthropic',
    window: overrides.window ?? 'week',
    label: overrides.label ?? 'Weekly',
    at: new Date(at),
    limit: 100,
    used,
    resetsAt: new Date(overrides.resetsAt ?? '2026-12-21T00:00:00.000Z'),
  };
}

/** The frame inputs the gauge layout renders from. */
function gaugeData(
  gauges: readonly Gauge[],
  readings: readonly Reading[] = [],
): WidgetData {
  return {
    gauges,
    gaugeReadings: readings,
    settings: { ...DEFAULT_SETTINGS, timezone: 'Europe/London' },
  };
}

/** The account balance with plenty left; prepaid credit has no reset. */
const healthy: Gauge = {
  id: 'openrouter.balance',
  provider: 'openrouter',
  window: 'balance',
  label: 'Balance',
  kind: 'balance',
  capacity: 50,
  remaining: 31.25,
  resetsAt: null,
  burnRate: 0.35,
  projection: new Date('2026-12-22T05:17:00.000Z'),
  warning: false,
  at: AT,
};

/**
 * A balance nearly spent, measured against the Settings weekly budget: the
 * budget is what gives a balance a reset (Monday), so empty can land before it.
 */
const warning: Gauge = {
  ...healthy,
  remaining: 6.1,
  resetsAt: new Date('2026-12-21T09:00:00.000Z'),
  burnRate: 2.4,
  projection: new Date('2026-12-20T11:26:00.000Z'),
  warning: true,
};

/** Claude's weekly allowance, on track. */
const weekly: Gauge = {
  id: 'anthropic.week',
  provider: 'anthropic',
  window: 'week',
  label: 'Weekly',
  kind: 'allowance',
  capacity: 100,
  remaining: 62,
  resetsAt: new Date('2026-12-21T00:00:00.000Z'),
  burnRate: 0.5,
  projection: new Date('2026-12-23T16:00:00.000Z'),
  warning: false,
  at: AT,
};

/** Claude's shorter 5-hour allowance, shown as the smaller secondary gauge. */
const fiveHour: Gauge = {
  id: 'anthropic.5h',
  provider: 'anthropic',
  window: '5h',
  label: '5-hour',
  kind: 'allowance',
  capacity: 100,
  remaining: 41,
  resetsAt: new Date('2026-12-18T15:00:00.000Z'),
  burnRate: 8,
  projection: new Date('2026-12-18T17:08:00.000Z'),
  warning: false,
  at: AT,
};

const healthyReadings: Reading[] = [
  balance('2026-12-14T09:00:00.000Z', 50),
  balance('2026-12-15T09:00:00.000Z', 46),
  balance('2026-12-16T09:00:00.000Z', 42),
  balance('2026-12-17T09:00:00.000Z', 37.5),
  balance('2026-12-18T09:00:00.000Z', 33.5),
  balance('2026-12-18T12:00:00.000Z', 31.25),
];

const warningReadings: Reading[] = [
  balance('2026-12-17T12:00:00.000Z', 22),
  balance('2026-12-18T00:00:00.000Z', 16),
  balance('2026-12-18T06:00:00.000Z', 10.5),
  balance('2026-12-18T12:00:00.000Z', 6.1),
];

const weekReadings: Reading[] = [
  allowance('2026-12-14T00:00:00.000Z', 0),
  allowance('2026-12-15T00:00:00.000Z', 8),
  allowance('2026-12-16T00:00:00.000Z', 16),
  allowance('2026-12-17T00:00:00.000Z', 24),
  allowance('2026-12-18T00:00:00.000Z', 31),
  allowance('2026-12-18T12:00:00.000Z', 38),
  allowance('2026-12-18T12:00:00.000Z', 20, { window: '5h', label: '5-hour' }),
];

describe('the gauge widget is registered', () => {
  it('maps the stored type names to the gauge and its sparkline', () => {
    expect(widgetFor('gauge')).not.toBeNull();
    expect(widgetFor('gauge-sparkline')).not.toBeNull();
  });
});

describe('the gauge, never usage', () => {
  it('reads remaining, so a nearly-spent gauge shows a small share left', () => {
    // The widget only ever sees the gauge's `remaining` — there is no `used`.
    expect('used' in warning).toBe(false);
    expect(percentLeft(healthy)).toBe(63);
    expect(percentLeft(warning)).toBe(12);
    // A used-heavy allowance reads its remaining, not the amount consumed.
    expect(percentLeft(weekly)).toBe(62);
  });

  it('keeps a slot for the balance beside a weekly and a short-window gauge', () => {
    const gauges = gaugesFrom(gaugeData([fiveHour, weekly, healthy]));
    expect(primaryGauge(gauges)?.id).toBe('anthropic.week');
    // Story 55: the OpenRouter balance is still shown, so it takes the
    // secondary slot ahead of Claude's shorter 5-hour window.
    expect(secondaryGauge(gauges)?.id).toBe('openrouter.balance');
    // With no balance, the shortest window is the secondary, as before.
    expect(secondaryGauge(gaugesFrom(gaugeData([fiveHour, weekly])))?.id).toBe(
      'anthropic.5h',
    );
    // A lone balance has no second gauge to pair with.
    expect(secondaryGauge(gaugesFrom(gaugeData([healthy])))).toBeNull();
  });

  it('writes the projection line as the ticket shows it', () => {
    // The account balance has no reset of its own, so no reset is shown.
    expect(projectionLine(healthy, 'Europe/London')).toBe('empty Tue 05:17');
    // A budgeted balance resets on Monday and can warn before it.
    expect(projectionLine(warning, 'Europe/London')).toBe(
      'empty Sun 11:26 · reset Mon 09:00',
    );
  });
});

describe('the gauge layout golden frames', () => {
  it('renders a healthy week to committed bytes and a reviewable PNG', async () => {
    const frame = await render(gaugesLayout, gaugeData([healthy], healthyReadings));

    // The spec's panel sizes: gray2 is 4 pixels per byte, bw1 is 8.
    expect(frame.gray2).toHaveLength(96_000);
    expect(frame.bw1).toHaveLength(48_000);
    await expectGoldenFrame('gauge-healthy', frame);
  });

  it('renders a week projected to run out before its reset in the warning style', async () => {
    const frame = await render(gaugesLayout, gaugeData([warning], warningReadings));

    await expectGoldenFrame('gauge-warning', frame);
  });

  it('renders a weekly gauge with a smaller secondary short-window gauge', async () => {
    const frame = await render(gaugesLayout, gaugeData([weekly, fiveHour], weekReadings));

    await expectGoldenFrame('gauge-secondary', frame);
  });

  it('renders the balance beside a weekly and a short-window gauge (story 55)', async () => {
    const frame = await render(
      gaugesLayout,
      gaugeData([fiveHour, weekly, healthy], weekReadings),
    );

    await expectGoldenFrame('gauge-balance-secondary', frame);
  });

  it('renders the same bytes on every run, from bundled fonts and no network', async () => {
    const data = gaugeData([weekly, fiveHour], weekReadings);
    const first = await render(gaugesLayout, data);
    const second = await render(gaugesLayout, data);

    expect(second.gray2).toEqual(first.gray2);
    expect(second.bw1).toEqual(first.bw1);
  });
});

