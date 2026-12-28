import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import type { Gauge } from '../src/gauges';
import {
  render,
  gaugesFrom,
  percentLeft,
  primaryGauge,
  resetLine,
  secondaryGauge,
  widgetFor,
  type WidgetData,
} from '../src/rendering';
import { gaugesLayout } from '../src/rendering/layouts/gauges';
import { DEFAULT_SETTINGS } from '../src/settings/settings';
import {
  createOpenRouterFetcher,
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

function gaugeData(gauges: readonly Gauge[]): WidgetData {
  return {
    gauges,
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
  at: AT,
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
  at: AT,
};

describe('the gauge widget is registered', () => {
  it('maps the stored type name to the gauge', () => {
    expect(widgetFor('gauge')).not.toBeNull();
  });
});

describe('the gauge, never usage', () => {
  it('reads remaining, so a nearly-spent gauge shows a small share left', () => {
    expect('used' in fiveHour).toBe(false);
    expect(percentLeft(healthy)).toBe(63);
    expect(percentLeft(weekly)).toBe(62);
    expect(percentLeft(fiveHour)).toBe(41);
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

  it('writes the reset line from the latest reading only', () => {
    expect(resetLine(weekly, 'Europe/London')).toBe('resets Mon 00:00');
    expect(resetLine(fiveHour, 'Europe/London')).toBe('resets Fri 15:00');
    expect(resetLine(healthy, 'Europe/London')).toBe('');
  });
});

describe('the gauge layout golden frames', () => {
  it('renders a healthy balance to committed bytes and a reviewable PNG', async () => {
    const frame = await render(gaugesLayout, gaugeData([healthy]));

    expect(frame.gray2).toHaveLength(96_000);
    expect(frame.bw1).toHaveLength(48_000);
    await expectGoldenFrame('gauge-healthy', frame);
  });

  it('renders a weekly allowance with its reset', async () => {
    const frame = await render(gaugesLayout, gaugeData([weekly]));

    await expectGoldenFrame('gauge-weekly', frame);
  });

  it('renders a weekly gauge with a smaller secondary short-window gauge', async () => {
    const frame = await render(gaugesLayout, gaugeData([weekly, fiveHour]));

    await expectGoldenFrame('gauge-secondary', frame);
  });

  it('renders the balance beside a weekly and a short-window gauge (story 55)', async () => {
    const frame = await render(gaugesLayout, gaugeData([fiveHour, weekly, healthy]));

    await expectGoldenFrame('gauge-balance-secondary', frame);
  });

  it('renders the same bytes on every run, from bundled fonts and no network', async () => {
    const data = gaugeData([weekly, fiveHour]);
    const first = await render(gaugesLayout, data);
    const second = await render(gaugesLayout, data);

    expect(second.gray2).toEqual(first.gray2);
    expect(second.bw1).toEqual(first.bw1);
  });
});
