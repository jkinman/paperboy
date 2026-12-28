import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it } from 'vitest';

import {
  calendarNameOf,
  calendarSource,
  createCalendarFetcher,
  listCalendarLinks,
  listCalendarLinkViews,
  normaliseCalendarUrl,
  type CalendarAgenda,
} from '../src/calendar';
import { addCalendarFromForm, removeCalendar } from '../src/dashboard/calendars';
import { createApiHarness, type ApiHarness } from './api-harness';

const workIcs = readFileSync(new URL('./fixtures/calendars/work.ics', import.meta.url), 'utf8');
const homeIcs = readFileSync(new URL('./fixtures/calendars/home.ics', import.meta.url), 'utf8');
const LONDON = 'Europe/London';
const WORK_URL = 'https://calendar.test/ical/work/private-abc123/basic.ics';
const HOME_URL = 'https://calendar.test/ical/home/private-def456/basic.ics';

const byUrl: Record<string, string> = { [WORK_URL]: workIcs, [HOME_URL]: homeIcs };
const fakeFetchIcs = async (url: string): Promise<string> => {
  const ics = byUrl[url];
  if (ics === undefined) {
    throw new Error('ICS fetch failed (404)');
  }
  return ics;
};

const open: ApiHarness[] = [];
afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

async function harness(): Promise<ApiHarness> {
  const api = await createApiHarness({ now: '2026-01-15T07:00:00Z', sources: [calendarSource] });
  open.push(api);
  await api.settings.write({ timezone: LONDON });
  api.fetchers.set(
    'calendar',
    createCalendarFetcher({
      urls: [],
      loadLinks: () => listCalendarLinks(api.deps.db),
      fetchIcs: fakeFetchIcs,
    }),
  );
  return api;
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    data.set(key, value);
  }
  return data;
}

function titlesOn(agenda: CalendarAgenda, date: string): [string, string][] {
  const day = agenda.days.find((candidate) => candidate.date === date);
  return (day?.events ?? []).map((event) => [event.title, event.calendar]);
}

describe('calendar links on Settings', () => {
  it('adds pasted links, merges every calendar into one agenda straight away', async () => {
    const api = await harness();

    const work = await addCalendarFromForm(api.deps, form({ url: WORK_URL, name: 'Work' }), fakeFetchIcs);
    expect(work.ok).toBe(true);
    const home = await addCalendarFromForm(api.deps, form({ url: ` ${HOME_URL} `, name: 'Home' }), fakeFetchIcs);
    expect(home.ok).toBe(true);

    const [status] = await api.sourceStatuses();
    expect(status?.lastError).toBeNull();
    expect(titlesOn(status?.sample as CalendarAgenda, '2026-01-16')).toEqual([
      ['Bin day', 'Home'],
      ['Team offsite', 'Work'],
      ['Standup', 'Work'],
    ]);
  });

  it('names a calendar from its X-WR-CALNAME when no name is given', async () => {
    const api = await harness();
    byUrl['https://calendar.test/named.ics'] = workIcs.replace(
      'BEGIN:VCALENDAR',
      'BEGIN:VCALENDAR\r\nX-WR-CALNAME:Family',
    );

    const result = await addCalendarFromForm(api.deps, form({ url: 'webcal://calendar.test/named.ics' }), fakeFetchIcs);

    expect(result.ok).toBe(true);
    const [link] = await listCalendarLinks(api.deps.db);
    expect(link).toMatchObject({ name: 'Family', url: 'https://calendar.test/named.ics' });
  });

  it('refuses a link that is not a URL, does not load, is not a calendar or is a duplicate', async () => {
    const api = await harness();
    byUrl['https://calendar.test/page.html'] = '<html></html>';

    const notUrl = await addCalendarFromForm(api.deps, form({ url: 'my calendar' }), fakeFetchIcs);
    const missing = await addCalendarFromForm(api.deps, form({ url: 'https://calendar.test/gone.ics' }), fakeFetchIcs);
    const notIcs = await addCalendarFromForm(api.deps, form({ url: 'https://calendar.test/page.html' }), fakeFetchIcs);
    await addCalendarFromForm(api.deps, form({ url: WORK_URL }), fakeFetchIcs);
    const duplicate = await addCalendarFromForm(api.deps, form({ url: WORK_URL }), fakeFetchIcs);

    expect([notUrl.ok, missing.ok, notIcs.ok, duplicate.ok]).toEqual([false, false, false, false]);
    expect(missing.message).toContain('404');
    expect(duplicate.message).toBe('That calendar is already added.');
    expect(await listCalendarLinks(api.deps.db)).toHaveLength(1);
  });

  it('removes a calendar and drops its events', async () => {
    const api = await harness();
    await addCalendarFromForm(api.deps, form({ url: WORK_URL, name: 'Work' }), fakeFetchIcs);
    await addCalendarFromForm(api.deps, form({ url: HOME_URL, name: 'Home' }), fakeFetchIcs);
    const work = (await listCalendarLinks(api.deps.db)).find((link) => link.name === 'Work');

    await removeCalendar(api.deps, work?.id ?? '');

    const [status] = await api.sourceStatuses();
    expect(titlesOn(status?.sample as CalendarAgenda, '2026-01-16')).toEqual([['Bin day', 'Home']]);
  });

  it('never shows the secret part of a link', async () => {
    const api = await harness();
    await addCalendarFromForm(api.deps, form({ url: WORK_URL, name: 'Work' }), fakeFetchIcs);

    const [view] = await listCalendarLinkViews(api.deps.db);

    expect(view.name).toBe('Work');
    expect(view.maskedUrl).not.toContain('private-abc123');
    expect(JSON.stringify(view)).not.toContain(WORK_URL);
  });

  it('says how to add a calendar when there are none', async () => {
    const api = await harness();
    await api.runCron();
    const [status] = await api.sourceStatuses();
    expect(status?.lastError).toContain('add a calendar link on the Settings page');
  });

  it('normalises webcal links and reads escaped calendar names', () => {
    expect(normaliseCalendarUrl('webcal://example.test/a.ics')).toBe('https://example.test/a.ics');
    expect(normaliseCalendarUrl('ftp://example.test/a.ics')).toBeNull();
    expect(calendarNameOf('BEGIN:VCALENDAR\r\nX-WR-CALNAME:Work\\, home\r\n')).toBe('Work, home');
  });
});
