import { describe, expect, it } from 'vitest';

import { formatUsd } from '../src/rendering/widgets/ai-usage';
import {
  createGrokFetcher,
  grokReadings,
  grokSpendWindows,
  grokUsageRequest,
  parseGrokBalance,
} from '../src/sources/grok';
import {
  createOpenRouterSpendFetcher,
  sumOpenRouterKeys,
} from '../src/sources/openrouter-spend';

const settings = { timezone: 'UTC' } as never;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('OpenRouter spend', () => {
  it('sums daily, weekly and monthly usage across every key', () => {
    expect(
      sumOpenRouterKeys([
        { usage_daily: 1.5, usage_weekly: 4, usage_monthly: 10 },
        { usage_daily: 0.25, usage_weekly: 1, usage_monthly: null },
        {},
      ]),
    ).toEqual({ today: 1.75, week: 5, month: 10, keys: 3 });
  });

  it('pages through the keys with the management key', async () => {
    const urls: string[] = [];
    const fetcher = createOpenRouterSpendFetcher({
      managementKey: 'mk',
      fetchImpl: async (url, init) => {
        urls.push(String(url));
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer mk');
        return jsonResponse({ data: [{ usage_daily: 2, usage_weekly: 3, usage_monthly: 4 }] });
      },
    });
    const spend = await fetcher({ now: new Date(), settings });
    expect(spend).toEqual({ today: 2, week: 3, month: 4, keys: 1 });
    expect(urls).toEqual(['https://openrouter.ai/api/v1/keys?offset=0']);
  });

  it('fails clearly without a management key', async () => {
    await expect(
      createOpenRouterSpendFetcher({})({ now: new Date(), settings }),
    ).rejects.toThrow('OPENROUTER_MANAGEMENT_KEY');
  });
});

describe('Grok', () => {
  const now = new Date('2026-12-18T20:00:00Z');

  it('reads the prepaid balance from negative cents', () => {
    expect(parseGrokBalance({ total: { val: '-4250' }, changes: [] })).toBe(42.5);
  });

  it('asks for daily USD from the earlier of Monday and the 1st', () => {
    expect(grokUsageRequest(now)).toMatchObject({
      analyticsRequest: {
        timeRange: {
          startTime: '2026-12-01 00:00:00',
          endTime: '2026-12-19 00:00:00',
          timezone: 'UTC',
        },
        timeUnit: 'TIME_UNIT_DAY',
        values: [{ name: 'usd', aggregation: 'AGGREGATION_SUM' }],
      },
    });
  });

  it('splits daily spend into today, this week and this month', () => {
    const point = (day: string, usd: number) => ({
      timestamp: `${day}T00:00:00Z`,
      values: [usd],
    });
    const windows = grokSpendWindows(
      {
        timeSeries: [
          {
            dataPoints: [
              point('2026-12-01', 10),
              point('2026-12-13', 5),
              point('2026-12-14', 2),
              point('2026-12-18', 1),
            ],
          },
        ],
      },
      now,
    );
    expect(windows).toEqual({ today: 1, week: 3, month: 18 });
  });

  it('finds the team from the key and returns balance and spend', async () => {
    const paths: string[] = [];
    const fetcher = createGrokFetcher({
      managementKey: 'xk',
      fetchImpl: async (url) => {
        const path = new URL(String(url)).pathname;
        paths.push(path);
        if (path === '/auth/management-keys/validation') {
          return jsonResponse({ teamId: 'team-1', scopeId: 'team-1' });
        }
        if (path.endsWith('/prepaid/balance')) {
          return jsonResponse({ total: { val: '-1000' }, changes: [] });
        }
        return jsonResponse({
          timeSeries: [
            { dataPoints: [{ timestamp: '2026-12-18T00:00:00Z', values: [0.5] }] },
          ],
          limitReached: false,
        });
      },
    });
    const usage = await fetcher({ now, settings });
    expect(usage).toEqual({ balance: 10, today: 0.5, week: 0.5, month: 0.5 });
    expect(paths).toContain('/v1/billing/teams/team-1/prepaid/balance');
    expect(paths).toContain('/v1/billing/teams/team-1/usage');
  });

  it('keeps the balance when the usage call fails', async () => {
    const fetcher = createGrokFetcher({
      managementKey: 'xk',
      teamId: 'team-2',
      fetchImpl: async (url) =>
        String(url).endsWith('/prepaid/balance')
          ? jsonResponse({ total: { val: '-250' } })
          : jsonResponse({}, 403),
    });
    expect(await fetcher({ now, settings })).toEqual({
      balance: 2.5,
      today: null,
      week: null,
      month: null,
    });
  });

  it('maps the balance onto a grok balance gauge reading', () => {
    const readings = grokReadings({ balance: 7, today: 0, week: 0, month: 0 }, now);
    expect(readings).toMatchObject([
      { kind: 'balance', provider: 'grok', window: 'balance', balance: 7 },
    ]);
  });
});

describe('formatUsd', () => {
  it('shows cents, thousands and missing values', () => {
    expect(formatUsd(5.386)).toBe('$5.39');
    expect(formatUsd(1234.5)).toBe('$1,235');
    expect(formatUsd(undefined)).toBe('—');
  });
});
