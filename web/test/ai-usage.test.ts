import { describe, expect, it } from 'vitest';

import { formatUsd, trackingNote } from '../src/rendering/widgets/ai-usage';
import {
  advanceTeam,
  createGrokFetcher,
  grokReadings,
  parseGrokLedger,
  summariseTeams,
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

  it('counts spend as credit bought less the balance, skipping failed top-ups', () => {
    expect(
      parseGrokLedger({
        total: { val: '-4137' },
        changes: [
          { changeOrigin: 'PURCHASE', topupStatus: 'SUCCEEDED', amount: { val: '-2000' } },
          { changeOrigin: 'AUTO_PURCHASE', topupStatus: 'SUCCEEDED', amount: { val: '-5000' } },
          { changeOrigin: 'AUTO_PURCHASE', topupStatus: 'FAILED_TO_CHARGE', amount: { val: '-5000' } },
          { changeOrigin: 'SPEND', amount: { val: '680' } },
        ],
      }),
    ).toEqual({ balance: 41.37, spent: 28.63 });
  });

  it('keeps one checkpoint per day and drops old ones', () => {
    const first = advanceTeam(undefined, 't', { balance: 10, spent: 5 }, now);
    const later = advanceTeam(first, 't', { balance: 8, spent: 7 }, new Date('2026-12-18T23:00:00Z'));
    expect(later.checkpoints).toEqual([{ date: '2026-12-18', spent: 5 }]);
    const stale = { ...first, checkpoints: [{ date: '2026-09-01', spent: 0 }, ...first.checkpoints] };
    expect(advanceTeam(stale, 't', { balance: 8, spent: 7 }, now).checkpoints).toEqual([
      { date: '2026-12-18', spent: 5 },
    ]);
  });

  it('measures today, this week and this month from the checkpoints and sums teams', () => {
    const team = (id: string, spent: number, balance: number) => ({
      id,
      balance,
      spent,
      checkpoints: [
        { date: '2026-12-01', spent: 0 },
        { date: '2026-12-14', spent: 20 },
        { date: '2026-12-18', spent: 50 },
      ],
    });
    expect(summariseTeams([team('a', 60, 40), team('b', 52, 1.5)], now)).toMatchObject({
      balance: 41.5,
      today: 12,
      week: 72,
      month: 112,
      trackedSince: null,
    });
  });

  it('says when counting started mid-month', () => {
    const team = { id: 'a', balance: 1, spent: 3, checkpoints: [{ date: '2026-12-18', spent: 1 }] };
    expect(summariseTeams([team], now)).toMatchObject({ today: 2, week: 2, month: 2, trackedSince: '2026-12-18' });
    expect(trackingNote('2026-12-18')).toBe('counting since Dec 18');
    expect(trackingNote(null)).toBeNull();
  });

  it('reads every key, finds each team and carries checkpoints forward', async () => {
    const balances: Record<string, string> = { 'team-1': '-1000', 'team-2': '-500' };
    const fetcher = createGrokFetcher({
      managementKeys: ['k1', 'k2'],
      fetchImpl: async (url, init) => {
        const key = new Headers(init?.headers).get('authorization')!.slice(7);
        const team = key === 'k1' ? 'team-1' : 'team-2';
        const path = new URL(String(url)).pathname;
        if (path === '/auth/management-keys/validation') {
          return jsonResponse({ teamId: team });
        }
        expect(path).toBe(`/v1/billing/teams/${team}/prepaid/balance`);
        return jsonResponse({
          total: { val: balances[team] },
          changes: [{ changeOrigin: 'PURCHASE', topupStatus: 'SUCCEEDED', amount: { val: '-2000' } }],
        });
      },
    });
    const first = await fetcher({ now, settings });
    expect(first).toMatchObject({ balance: 15, today: 0, week: 0, month: 0 });
    balances['team-2'] = '-200';
    const second = await fetcher({ now: new Date('2026-12-18T21:00:00Z'), settings, previous: first });
    expect(second).toMatchObject({ balance: 12, today: 3, week: 3, month: 3, trackedSince: '2026-12-18' });
  });

  it('fails clearly without a key', async () => {
    await expect(createGrokFetcher({})({ now, settings })).rejects.toThrow('XAI_MANAGEMENT_KEY');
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
