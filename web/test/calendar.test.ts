/**
 * The calendar source and its agenda (web/SPEC.md → Modules → Widgets "calendar
 * (merged ICS agenda)"; ticket #21).
 *
 * The module has one seam: `buildAgenda`, which turns recorded ICS fixtures and
 * the Settings timezone into a render-ready agenda. Everything the ticket asks
 * for — all-day, timed, multi-day and recurring events; merging several
 * calendars; ordering; the settings timezone across a DST change — is observed
 * through it. The widget itself is pinned by golden frames (Seam 2, in
 * `golden-frame.test.ts`); the source's registration and fetch are checked
 * through the existing cron and Sources-page seam.
 */

import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it } from 'vitest';

import {
  buildAgenda,
  DEFAULT_AGENDA_DAYS,
  calendarSource,
  createCalendarFetcher,
  type AgendaEvent,
  type CalendarAgenda,
  type CalendarFeed,
} from '../src/calendar';
import { calendarWidget, widgetFor } from '../src/rendering';
import { appSources } from '../src/sources/definitions';
import { createApiHarness, type ApiHarness } from './api-harness';
const workIcs = readFileSync(
  new URL('./fixtures/calendars/work.ics', import.meta.url),
  'utf8',
);
const homeIcs = readFileSync(
  new URL('./fixtures/calendars/home.ics', import.meta.url),
  'utf8',
);
const dstIcs = readFileSync(
  new URL('./fixtures/calendars/dst.ics', import.meta.url),
  'utf8',
);

const LONDON = 'Europe/London';
const WORK: CalendarFeed = { name: 'Work', ics: workIcs };
const HOME: CalendarFeed = { name: 'Home', ics: homeIcs };

/** Builds an agenda from feeds at a fixed instant, as a source fetch would. */
function agendaAt(
  feeds: readonly CalendarFeed[],
  now: string,
  options: { timezone?: string; days?: number } = {},
): CalendarAgenda {
  return buildAgenda({
    feeds,
    timezone: options.timezone ?? LONDON,
    now: new Date(now),
    days: options.days,
  });
}

/** The events listed on one local date, in order. */
function eventsOn(agenda: CalendarAgenda, date: string): readonly AgendaEvent[] {
  const day = agenda.days.find((candidate) => candidate.date === date);
  return day?.events ?? [];
}

/** The compact shape a test compares: time, title and calendar. */
function rows(agenda: CalendarAgenda, date: string) {
  return eventsOn(agenda, date).map((event) => [
    event.time,
    event.title,
    event.calendar,
  ]);
}

const open: ApiHarness[] = [];

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

describe('parsing recorded ICS', () => {
  it('reads a timed event and shows it in the agenda timezone', () => {
    const agenda = agendaAt([WORK], '2026-01-15T07:00:00Z');

    expect(rows(agenda, '2026-01-15')).toEqual([
      ['09:30', 'Standup', 'Work'],
      ['14:00', 'Design review', 'Work'],
    ]);
  });

  it('reads a UTC (Z) datetime as an instant', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:sync@work',
      'SUMMARY:Sync',
      'DTSTART:20260115T170000Z',
      'DTEND:20260115T173000Z',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ].join('\n');
    const agenda = agendaAt([{ name: 'Work', ics }], '2026-01-15T07:00:00Z');

    // 17:00Z in Europe/London (GMT in January) is 17:00.
    expect(rows(agenda, '2026-01-15')).toEqual([['17:00', 'Sync', 'Work']]);
    expect(eventsOn(agenda, '2026-01-15')[0]?.start).toBe(
      Date.UTC(2026, 0, 15, 17, 0),
    );
  });

  it('reads an all-day event, unfolding a folded summary line', () => {
    const agenda = agendaAt([WORK], '2026-01-15T07:00:00Z');
    const [offsite] = eventsOn(agenda, '2026-01-16').filter(
      (event) => event.title === 'Team offsite',
    );

    expect(offsite).toMatchObject({ time: 'All day', allDay: true, calendar: 'Work' });
  });

  it('lists a multi-day event on every day it covers', () => {
    const agenda = agendaAt([WORK], '2026-01-15T07:00:00Z');

    const first = eventsOn(agenda, '2026-01-16').find(
      (event) => event.title === 'Team offsite',
    );
    const second = eventsOn(agenda, '2026-01-17').find(
      (event) => event.title === 'Team offsite',
    );
    const third = eventsOn(agenda, '2026-01-18').find(
      (event) => event.title === 'Team offsite',
    );

    expect(first).toMatchObject({ allDay: true, continues: false });
    expect(second).toMatchObject({ allDay: true, continues: true });
    expect(third).toMatchObject({ allDay: true, continues: true });
    // DTEND is exclusive: 16–19 January covers three days, not four.
    expect(
      eventsOn(agenda, '2026-01-19').some((event) => event.title === 'Team offsite'),
    ).toBe(false);
  });

  it('expands a weekly recurring event into its occurrences', () => {
    const agenda = agendaAt([WORK], '2026-01-15T07:00:00Z');

    // Weekdays only: Thursday 15 and Friday 16, but not the weekend.
    expect(rows(agenda, '2026-01-15')).toContainEqual(['09:30', 'Standup', 'Work']);
    expect(rows(agenda, '2026-01-16')).toContainEqual(['09:30', 'Standup', 'Work']);
    expect(rows(agenda, '2026-01-17')).not.toContainEqual([
      '09:30',
      'Standup',
      'Work',
    ]);
    expect(rows(agenda, '2026-01-18')).not.toContainEqual([
      '09:30',
      'Standup',
      'Work',
    ]);
  });

  it('stops a recurring event at its UNTIL', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:limited@work',
      'SUMMARY:Limited',
      'DTSTART;TZID=Europe/London:20260115T090000',
      'DTEND;TZID=Europe/London:20260115T093000',
      'RRULE:FREQ=DAILY;UNTIL=20260116T090000Z',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ].join('\n');
    const agenda = agendaAt([{ name: 'Work', ics }], '2026-01-15T07:00:00Z');

    expect(rows(agenda, '2026-01-15')).toContainEqual(['09:00', 'Limited', 'Work']);
    expect(rows(agenda, '2026-01-16')).toContainEqual(['09:00', 'Limited', 'Work']);
    expect(rows(agenda, '2026-01-17')).not.toContainEqual([
      '09:00',
      'Limited',
      'Work',
    ]);
  });

  it('lists a timed event that runs past midnight on both days', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:night@work',
      'SUMMARY:Night shift',
      'DTSTART:20260116T200000Z',
      'DTEND:20260117T020000Z',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ].join('\n');
    const agenda = agendaAt([{ name: 'Work', ics }], '2026-01-16T07:00:00Z');

    expect(rows(agenda, '2026-01-16')).toEqual([['20:00', 'Night shift', 'Work']]);
    expect(eventsOn(agenda, '2026-01-17')[0]).toMatchObject({
      time: '',
      continues: true,
      allDay: false,
    });
  });
});

describe('merging and ordering across calendars', () => {
  it('merges several calendars and sorts all-day before timed', () => {
    const agenda = agendaAt([WORK, HOME], '2026-01-15T07:00:00Z');

    // Thursday: two work events and a home event, in start order.
    expect(rows(agenda, '2026-01-15')).toEqual([
      ['09:30', 'Standup', 'Work'],
      ['14:00', 'Design review', 'Work'],
      ['21:00', 'Dentist', 'Home'],
    ]);

    // Friday: all-day events first (by title), then the timed event.
    expect(rows(agenda, '2026-01-16')).toEqual([
      ['All day', 'Bin day', 'Home'],
      ['All day', 'Team offsite', 'Work'],
      ['09:30', 'Standup', 'Work'],
    ]);
  });
});

describe('the settings timezone', () => {
  it('converts an event in another timezone into the settings timezone', () => {
    const agenda = agendaAt([HOME], '2026-01-15T07:00:00Z');

    // 16:00 in New York is 21:00 in London in January.
    expect(rows(agenda, '2026-01-15')).toEqual([['21:00', 'Dentist', 'Home']]);
  });

  it('keeps a recurring local time across a DST change while its instant shifts', () => {
    const agenda = agendaAt([{ name: 'DST', ics: dstIcs }], '2026-03-27T07:00:00Z');

    const before = eventsOn(agenda, '2026-03-27').find(
      (event) => event.title === 'Morning',
    );
    const after = eventsOn(agenda, '2026-03-29').find(
      (event) => event.title === 'Morning',
    );

    // Clocks go forward in London on 29 March 2026 (GMT → BST): 09:00 stays
    // 09:00 on the panel, but the instant behind it moves an hour earlier.
    expect(before?.time).toBe('09:00');
    expect(before?.start).toBe(Date.UTC(2026, 2, 27, 9, 0));
    expect(after?.time).toBe('09:00');
    expect(after?.start).toBe(Date.UTC(2026, 2, 29, 8, 0));
  });

  it('keeps an all-day date across a DST change', () => {
    const agenda = agendaAt([{ name: 'DST', ics: dstIcs }], '2026-03-27T07:00:00Z');

    const clocks = eventsOn(agenda, '2026-03-29').find(
      (event) => event.title === 'Clocks change',
    );
    expect(clocks).toMatchObject({
      date: '2026-03-29',
      allDay: true,
      time: 'All day',
    });
  });
});

describe('the agenda window', () => {
  it('starts today and includes only the requested number of days', () => {
    const agenda = agendaAt([WORK], '2026-01-14T07:00:00Z', { days: 2 });

    expect(agenda.days.map((day) => day.date)).toEqual([
      '2026-01-14',
      '2026-01-15',
    ]);
    // 14 January is empty; the offsite (16–18) falls outside the window.
    expect(eventsOn(agenda, '2026-01-14')).toEqual([]);
    expect(agenda.days.every((day) => day.events.every((event) => event.allDay || event.title !== 'Team offsite'))).toBe(true);
  });

  it('labels today and tomorrow, then names the weekday and date', () => {
    const agenda = agendaAt([], '2026-01-15T07:00:00Z');

    expect(agenda.days).toHaveLength(DEFAULT_AGENDA_DAYS);
    expect(agenda.days.map((day) => day.label)).toEqual([
      'Today',
      'Tomorrow',
      'Sat 17 Jan',
      'Sun 18 Jan',
    ]);
    expect(agenda.days.every((day) => day.events.length === 0)).toBe(true);
  });
});

describe('the calendar source', () => {
  it('is registered with its interval and needs no environment credential', () => {
    expect(appSources.get('calendar')).toMatchObject({ id: 'calendar' });
    expect(appSources.get('calendar')?.credentials).toBeUndefined();
    expect(appSources.get('calendar')?.intervalMs).toBeGreaterThan(0);
  });

  it('is reachable as a layout widget by its type name', () => {
    expect(widgetFor('calendar')).toBe(calendarWidget);
  });

  it('fetches its ICS URLs and stores the merged agenda on the cron tick', async () => {
    const api = await createApiHarness({
      now: '2026-01-15T07:00:00Z',
      sources: [calendarSource],
      env: { PAPERBOY_ICS_URLS: 'https://work.test/cal.ics' },
    });
    open.push(api);

    await api.settings.write({ timezone: LONDON });

    const byUrl: Record<string, string> = {
      'https://work.test/cal.ics': workIcs,
      'https://home.test/cal.ics': homeIcs,
    };
    api.fetchers.set(
      'calendar',
      createCalendarFetcher({
        urls: ['https://work.test/cal.ics', 'https://home.test/cal.ics'],
        fetchIcs: async (url) => byUrl[url] ?? '',
      }),
    );

    await api.runCron();
    expect(api.fetchers.calls).toEqual(['calendar']);

    const [status] = await api.sourceStatuses();
    expect(status?.lastError).toBeNull();
    const stored = status?.sample as CalendarAgenda;
    expect(stored.timezone).toBe(LONDON);
    expect(rows(stored, '2026-01-16')).toEqual([
      ['All day', 'Bin day', 'Home'],
      ['All day', 'Team offsite', 'Work'],
      ['09:30', 'Standup', 'Work'],
    ]);
  });

  it('keeps the last good agenda when a fetch fails', async () => {
    const api = await createApiHarness({
      now: '2026-01-15T07:00:00Z',
      sources: [calendarSource],
    });
    open.push(api);

    api.fetchers.set(
      'calendar',
      createCalendarFetcher({
        urls: ['https://work.test/cal.ics'],
        fetchIcs: async () => workIcs,
      }),
    );
    await api.runCron();
    const good = (await api.sourceStatuses())[0]?.sample;

    api.clock.advance(20 * 60_000);
    api.fetchers.set(
      'calendar',
      createCalendarFetcher({
        urls: ['https://work.test/cal.ics'],
        fetchIcs: async () => {
          throw new Error('upstream 500');
        },
      }),
    );
    await api.runCron();

    const [status] = await api.sourceStatuses();
    expect(status?.lastError).toBe('work.test: upstream 500');
    expect(status?.sample).toEqual(good);
  });

  it('makes a device see a new frame when the agenda changes', async () => {
    const api = await createApiHarness({
      now: '2026-01-15T07:00:00Z',
      sources: [calendarSource],
    });
    open.push(api);

    const before = await api.device().getFrame();
    expect(before.status).toBe(200);

    api.fetchers.set(
      'calendar',
      createCalendarFetcher({
        urls: ['https://work.test/cal.ics'],
        fetchIcs: async () => workIcs,
      }),
    );
    await api.runCron();

    api.clock.advance(60_000);
    const after = await api.device().getFrame({ ifNoneMatch: before.etag ?? '' });
    expect(after.status).toBe(200);
    expect(after.etag).not.toBe(before.etag);
  });
});
