/**
 * The source registry, the per-minute cron and the Settings store (web/SPEC.md
 * → Modules → Source registry, → Pipeline; ticket #19).
 *
 * Everything is observed through the seams the spec names: the cron route as
 * Vercel calls it, the frame the device polls, and the small read/write the
 * Sources and Settings pages use. A source fetcher, the clock, the environment
 * and the database are all injected, so nothing here touches the network or the
 * wall clock.
 */

import { afterEach, describe, expect, it } from 'vitest';

import type { SourceFetcher } from '../src/api/deps';
import {
  createApiHarness,
  type ApiHarness,
} from './api-harness';

const open: ApiHarness[] = [];

async function harness(
  options?: Parameters<typeof createApiHarness>[0],
): Promise<ApiHarness> {
  const api = await createApiHarness(options);
  open.push(api);
  return api;
}

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

describe('the cron tick: due sources only', () => {
  it('fetches a due source and skips one whose interval has not elapsed', async () => {
    const api = await harness({
      sources: [
        { id: 'fast', intervalMs: 60_000 },
        { id: 'slow', intervalMs: 15 * 60_000 },
      ],
    });
    api.fetchers.value('fast', { n: 1 });
    api.fetchers.value('slow', { n: 1 });

    // Never fetched, so both are due on the first tick.
    const first = await api.runCron();
    expect(first.status).toBe(200);
    expect(api.fetchers.calls).toEqual(['fast', 'slow']);

    // A minute later only the minute source is due; the quarter-hour one waits.
    api.clock.advance(60_000);
    const second = await api.runCron();
    expect(second.status).toBe(200);
    expect(api.fetchers.calls).toEqual(['fast', 'slow', 'fast']);
  });

  it('records the last run per source so a later tick can tell due from not', async () => {
    const api = await harness({
      sources: [{ id: 'fast', intervalMs: 60_000 }],
    });
    api.fetchers.value('fast', 1);

    await api.runCron();
    const [status] = await api.sourceStatuses();
    expect(status?.lastFetchedAt?.toISOString()).toBe(
      '2026-01-01T00:00:00.000Z',
    );
  });
});

describe('a failing fetch', () => {
  it('keeps the last good value and records the error', async () => {
    const api = await harness({
      sources: [{ id: 'feed', intervalMs: 60_000 }],
    });

    api.fetchers.value('feed', { temp: 12 });
    await api.runCron();

    api.clock.advance(60_000);
    api.fetchers.fail('feed', new Error('upstream 503'));
    await api.runCron();

    const [feed] = await api.sourceStatuses();
    // The good value and its timestamp survive, so a widget can show stale data...
    expect(feed?.sample).toEqual({ temp: 12 });
    expect(feed?.lastFetchedAt?.toISOString()).toBe(
      '2026-01-01T00:00:00.000Z',
    );
    // ...and the page can show what went wrong.
    expect(feed?.lastError).toBe('upstream 503');

    // A later success clears the error.
    api.clock.advance(60_000);
    api.fetchers.value('feed', { temp: 9 });
    await api.runCron();
    const [recovered] = await api.sourceStatuses();
    expect(recovered?.lastError).toBeNull();
    expect(recovered?.sample).toEqual({ temp: 9 });
  });

  it('records a value that fails the source schema as an error', async () => {
    const api = await harness({
      sources: [
        {
          id: 'feed',
          intervalMs: 60_000,
          schema: {
            safeParse: (value) =>
              typeof value === 'number'
                ? { success: true as const, data: value }
                : {
                    success: false as const,
                    error: { message: 'expected a number' },
                  },
          },
        },
      ],
    });

    api.fetchers.value('feed', 'not a number');
    await api.runCron();

    const [feed] = await api.sourceStatuses();
    expect(feed?.sample).toBeNull();
    expect(feed?.lastError).toBe('expected a number');
  });
});

describe('a changed value reaches the device', () => {
  it('makes a dependent device get a new frame on its next poll', async () => {
    const api = await harness({
      sources: [{ id: 'weather', intervalMs: 60_000 }],
    });
    api.fetchers.value('weather', { temp: 10 });

    // The device polls before the source has any value.
    const first = await api.device().getFrame();
    expect(first.status).toBe(200);

    // The cron stores the value...
    await api.runCron();

    // ...so the next poll is a new frame, not a cache hit.
    api.clock.advance(60_000);
    const second = await api.device().getFrame({ ifNoneMatch: first.etag! });
    expect(second.status).toBe(200);
    expect(second.etag).not.toBe(first.etag);

    // The value changing again changes the frame again.
    api.fetchers.value('weather', { temp: 22 });
    api.clock.advance(60_000);
    await api.runCron();
    const third = await api.device().getFrame({ ifNoneMatch: second.etag! });
    expect(third.status).toBe(200);
    expect(third.etag).not.toBe(second.etag);
  });
});

describe('the cron route is secret-guarded', () => {
  it('refuses a caller without the Vercel cron secret and does no work', async () => {
    const api = await harness({
      sources: [{ id: 'feed', intervalMs: 60_000 }],
      cronSecret: 's3cret',
    });
    api.fetchers.value('feed', 1);

    const missing = await api.request('/api/cron/sources');
    expect(missing.status).toBe(401);
    expect(api.fetchers.calls).toEqual([]);

    const wrong = await api.runCron({ authorization: 'Bearer nope' });
    expect(wrong.status).toBe(401);
    expect(api.fetchers.calls).toEqual([]);

    const allowed = await api.runCron({ authorization: 'Bearer s3cret' });
    expect(allowed.status).toBe(200);
    expect(api.fetchers.calls).toEqual(['feed']);
  });

  it('fails closed when no secret is configured', async () => {
    const api = await harness({
      sources: [{ id: 'feed', intervalMs: 60_000 }],
      cronSecret: '',
    });
    api.fetchers.value('feed', 1);

    const attempt = await api.runCron({ authorization: 'Bearer ' });
    expect(attempt.status).toBe(401);
    expect(api.fetchers.calls).toEqual([]);
  });
});

describe('the Sources page data', () => {
  it('lists each source with its sample, interval and missing credentials', async () => {
    const api = await harness({
      sources: [
        { id: 'weather', intervalMs: 60_000 },
        {
          id: 'calendar',
          intervalMs: 60_000,
          credentials: ['PAPERBOY_ICS_URLS'],
        },
        {
          id: 'openrouter',
          intervalMs: 60_000,
          credentials: ['OPENROUTER_MANAGEMENT_KEY'],
        },
      ],
      env: { PAPERBOY_ICS_URLS: 'https://example.test/cal.ics' },
    });
    api.fetchers.value('weather', { temp: 12 });
    api.fetchers.value('calendar', 'agenda');
    api.fetchers.value('openrouter', 20);

    await api.runCron();

    const statuses = await api.sourceStatuses();
    const byId = new Map(statuses.map((status) => [status.id, status]));

    expect(byId.get('weather')?.sample).toEqual({ temp: 12 });
    expect(byId.get('weather')?.missingCredentials).toEqual([]);
    // A source whose Doppler secret is present lists none missing...
    expect(byId.get('calendar')?.missingCredentials).toEqual([]);
    // ...and one whose secret is absent names it, so the page can flag it.
    expect(byId.get('openrouter')?.missingCredentials).toEqual([
      'OPENROUTER_MANAGEMENT_KEY',
    ]);
  });
});

describe('settings', () => {
  it('persists what the owner saves and hands it to a source', async () => {
    let seen: string | undefined;
    const fetcher: SourceFetcher = async (context) => {
      seen = context.settings.timezone;
      return { ok: true };
    };

    const api = await harness({
      sources: [{ id: 'feed', intervalMs: 60_000 }],
    });
    api.fetchers.set('feed', fetcher);

    await api.settings.write({
      timezone: 'Europe/London',
      units: 'imperial',
      weatherLocation: { name: 'London', latitude: 51.5, longitude: -0.12 },
      budgets: { openrouter: 20 },
    });

    // Persisted: a fresh read returns the saved values.
    const saved = await api.settings.read();
    expect(saved.timezone).toBe('Europe/London');
    expect(saved.units).toBe('imperial');
    expect(saved.weatherLocation).toEqual({
      name: 'London',
      latitude: 51.5,
      longitude: -0.12,
    });
    expect(saved.budgets).toEqual({ openrouter: 20 });

    // Readable by sources: the fetch context carries them.
    await api.runCron();
    expect(seen).toBe('Europe/London');
  });

  it('is readable by widgets: a settings change reaches the next poll', async () => {
    const api = await harness();

    await api.settings.write({ units: 'metric' });
    const first = await api.device().getFrame();
    expect(first.status).toBe(200);

    api.clock.advance(60_000);
    await api.settings.write({ units: 'imperial' });
    const second = await api.device().getFrame({ ifNoneMatch: first.etag! });

    expect(second.status).toBe(200);
    expect(second.etag).not.toBe(first.etag);
  });

  it('starts from sane defaults before anything is saved', async () => {
    const api = await harness();
    expect(await api.settings.read()).toEqual({
      timezone: 'UTC',
      units: 'metric',
      weatherLocation: null,
      budgets: {},
    });
  });

  it('looks up the weather coordinates from the city name on save', async () => {
    const api = await harness();
    const form = new FormData();
    form.set('timezone', 'Europe/London');
    form.set('units', 'imperial');
    form.set('weatherLocationName', 'London');
    form.set('budgets', 'openrouter = 20\nanthropic = 100.5');

    let lookedUp: string | undefined;
    const result = await api.settings.saveForm(form, async (name) => {
      lookedUp = name;
      return { name: 'London', latitude: 51.5072, longitude: -0.1276 };
    });
    expect(result.ok).toBe(true);

    expect(lookedUp).toBe('London');
    const saved = await api.settings.read();
    expect(saved.budgets).toEqual({ openrouter: 20, anthropic: 100.5 });
    expect(saved.weatherLocation).toEqual({
      name: 'London',
      latitude: 51.5072,
      longitude: -0.1276,
    });
  });

  it('keeps the stored coordinates when the city name is unchanged', async () => {
    const api = await harness();
    await api.settings.write({
      weatherLocation: { name: 'London', latitude: 51.5072, longitude: -0.1276 },
    });
    const form = new FormData();
    form.set('timezone', 'Europe/London');
    form.set('units', 'metric');
    form.set('weatherLocationName', 'London');
    form.set('budgets', '');

    const result = await api.settings.saveForm(form, async () => {
      throw new Error('the unchanged city must not be looked up again');
    });
    expect(result.ok).toBe(true);
    expect((await api.settings.read()).weatherLocation).toEqual({
      name: 'London',
      latitude: 51.5072,
      longitude: -0.1276,
    });
  });

  it('turns weather off when the city is blank and reports an unknown city', async () => {
    const api = await harness();
    await api.settings.write({
      weatherLocation: { name: 'London', latitude: 51.5072, longitude: -0.1276 },
    });
    const unknown = new FormData();
    unknown.set('timezone', 'UTC');
    unknown.set('units', 'metric');
    unknown.set('weatherLocationName', 'Nowhereville');
    unknown.set('budgets', '');
    const failed = await api.settings.saveForm(unknown, async () => null);
    expect(failed.ok).toBe(false);
    expect(failed.message).toContain('Nowhereville');
    expect((await api.settings.read()).weatherLocation?.name).toBe('London');

    const blank = new FormData();
    blank.set('timezone', 'UTC');
    blank.set('units', 'metric');
    blank.set('weatherLocationName', '');
    blank.set('budgets', '');
    const cleared = await api.settings.saveForm(blank, async () => {
      throw new Error('a blank city must not be looked up');
    });
    expect(cleared.ok).toBe(true);
    expect((await api.settings.read()).weatherLocation).toBeNull();
  });

  it('refuses a malformed budget line instead of storing it', async () => {
    const api = await harness();
    const form = new FormData();
    form.set('timezone', 'UTC');
    form.set('units', 'metric');
    form.set('budgets', 'openrouter 20');

    const result = await api.settings.saveForm(form);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('openrouter 20');
    expect((await api.settings.read()).budgets).toEqual({});
  });
});
