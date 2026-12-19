import { describe, expect, it } from 'vitest';

import { botLine, creditLine } from '../src/rendering/widgets/ai-usage';
import {
  createGrokBotFetcher,
  normaliseGrokBot,
  parseResetLabel,
  shortBotName,
} from '../src/sources/grokbot';

const settings = { timezone: 'UTC' } as never;

const daily = {
  snapshot_date: '2026-12-18',
  weekly_pct_used: 26.1,
  credits_remaining_usd: 41.49,
  reset_at: 'Thursday, Dec 24 at 15:37 PT',
  grok_bot_share_of_limit_pct: 21.7,
  updated_at: '2026-12-18T16:37:06Z',
  raw_payload: { captured_at: '2026-12-18T16:36:26Z' },
};

const bots = [
  { snapshot_date: '2026-12-18', bot_name: 'Grok Bot', share_pct: 23 },
  { snapshot_date: '2026-12-18', bot_name: 'Billy Walsh - Content Creator', share_pct: 24 },
  { snapshot_date: '2026-12-17', bot_name: 'Old Bot', share_pct: 90 },
  { snapshot_date: '2026-12-18', bot_name: 'Adam - The Recruiter', share_pct: 20 },
  { snapshot_date: '2026-12-18', bot_name: 'Jarod3000 - Project Manager', share_pct: 11 },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('Grok Bot source', () => {
  it('turns the PT reset label into an instant, across DST and the new year', () => {
    expect(parseResetLabel('Thursday, Dec 24 at 15:37 PT', new Date('2026-12-18T16:36:26Z'))).toBe(
      '2026-12-24T23:37:00.000Z',
    );
    expect(parseResetLabel('Monday, Jul 6 at 09:05 PT', new Date('2026-07-01T00:00:00Z'))).toBe(
      '2026-07-06T16:05:00.000Z',
    );
    expect(parseResetLabel('Friday, Jan 1 at 08:00 PT', new Date('2026-12-30T00:00:00Z'))).toBe(
      '2027-01-01T16:00:00.000Z',
    );
    expect(parseResetLabel('soon', new Date())).toBeNull();
  });

  it('shortens bot names to the part before the role', () => {
    expect(shortBotName('Billy Walsh - Content Creator')).toBe('Billy Walsh');
    expect(shortBotName('April O’Neil- Journalist')).toBe('April O’Neil');
    expect(shortBotName('Grok Bot')).toBe('Grok Bot');
  });

  it('normalises the latest snapshot with that day’s bots, biggest first', () => {
    expect(normaliseGrokBot(daily, bots)).toEqual({
      snapshotDate: '2026-12-18',
      capturedAt: '2026-12-18T16:36:26Z',
      weeklyPctUsed: 26.1,
      grokBotPctOfLimit: 21.7,
      creditsUsd: 41.49,
      resetsAt: '2026-12-24T23:37:00.000Z',
      resetLabel: 'Thursday, Dec 24 at 15:37 PT',
      bots: [
        { name: 'Billy Walsh - Content Creator', sharePct: 24 },
        { name: 'Grok Bot', sharePct: 23 },
        { name: 'Adam - The Recruiter', sharePct: 20 },
        { name: 'Jarod3000 - Project Manager', sharePct: 11 },
      ],
    });
  });

  it('reads both tables from Supabase with the publishable key', async () => {
    const urls: string[] = [];
    const fetcher = createGrokBotFetcher({
      url: 'https://example.supabase.co/',
      key: 'pk',
      fetchImpl: async (url, init) => {
        urls.push(String(url));
        const headers = new Headers(init?.headers);
        expect(headers.get('apikey')).toBe('pk');
        expect(headers.get('authorization')).toBe('Bearer pk');
        return jsonResponse(String(url).includes('grokbot_daily_usage') ? [daily] : bots);
      },
    });
    const usage = await fetcher({ now: new Date(), settings });
    expect(usage.weeklyPctUsed).toBe(26.1);
    expect(urls[0]).toBe(
      'https://example.supabase.co/rest/v1/grokbot_daily_usage?select=*&order=snapshot_date.desc&limit=1',
    );
    expect(urls[1]).toContain('grokbot_bot_usage_daily?');
    expect(urls[1]).toContain('snapshot_date=eq.2026-12-18');
  });

  it('fails clearly when unconfigured or empty', async () => {
    await expect(createGrokBotFetcher({})({ now: new Date(), settings })).rejects.toThrow(
      'GROKBOT_SUPABASE_URL',
    );
    const empty = createGrokBotFetcher({ url: 'https://x', key: 'k', fetchImpl: async () => jsonResponse([]) });
    await expect(empty({ now: new Date(), settings })).rejects.toThrow('no rows');
  });
});

describe('Grok widget lines', () => {
  const usage = normaliseGrokBot(daily, bots);

  it('lists the bot share of the limit and the top three bots', () => {
    expect(botLine(usage)).toBe(
      'Bots used 21.7% of limit · Billy Walsh 24% · Grok Bot 23% · Adam 20%',
    );
  });

  it('prefers live xAI credits and shows spend with the tracking start', () => {
    expect(
      creditLine(usage, { balance: 49.46, today: 1.5, week: 3, month: 3, trackedSince: '2026-12-19' }),
    ).toBe('xAI credits $49.46 · spent today $1.50 · week $3.00 · since Dec 19');
    expect(creditLine(usage, null)).toBe('xAI credits $41.49');
    expect(creditLine(null, null)).toBe('credits not connected: add XAI_MANAGEMENT_KEY');
  });
});
