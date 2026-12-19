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
    expect(balance?.remaining).toBeCloseTo(77.090909901, 9);
    expect(balance?.resetsAt).toBeNull();
    expect(balance?.capacity).toBe(610);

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
    expect(balance?.resetsAt?.toISOString()).toBe('2026-12-21T00:00:00.000Z');
  });

  it('measures the account against the last top-up the history shows', () => {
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

const warning: Gauge = {
  ...healthy,
  remaining: 6.1,
  resetsAt: new Date('2026-12-21T09:00:00.000Z'),
  burnRate: 2.4,
  projection: new Date('2026-12-20T11:26:00.000Z'),
  warning: true,
};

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
    expect('used' in warning).toBe(false);
    expect(percentLeft(healthy)).toBe(63);
    expect(percentLeft(warning)).toBe(12);
    expect(percentLeft(weekly)).toBe(62);
  });

  it('keeps a slot for the balance beside a weekly and a short-window gauge', () => {
    const gauges = gaugesFrom(gaugeData([fiveHour, weekly, healthy]));
    expect(primaryGauge(gauges)?.id).toBe('anthropic.week');
    expect(secondaryGauge(gauges)?.id).toBe('openrouter.balance');
    expect(secondaryGauge(gaugesFrom(gaugeData([fiveHour, weekly])))?.id).toBe(
      'anthropic.5h',
    );
    expect(secondaryGauge(gaugesFrom(gaugeData([healthy])))).toBeNull();
  });

  it('writes the projection line as the ticket shows it', () => {
    expect(projectionLine(healthy, 'Europe/London')).toBe('empty Tue 05:17');
    expect(projectionLine(warning, 'Europe/London')).toBe(
      'empty Sun 11:26 · reset Mon 09:00',
    );
  });
});

describe('the gauge layout golden frames', () => {
  it('renders a healthy week to committed bytes and a reviewable PNG', async () => {
    const frame = await render(gaugesLayout, gaugeData([healthy], healthyReadings));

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
