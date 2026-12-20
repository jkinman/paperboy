/**
 * The calendar's agenda (web/SPEC.md → Widgets → calendar: "Agenda for today and
 * the next few days; merges several calendars").
 *
 * `buildAgenda` is the module's one seam: recorded ICS text and the Settings
 * timezone go in; a render-ready agenda comes out. Behind it, occurrences are
 * parsed, expanded and merged, converted to the Settings timezone and sorted —
 * all-day events first, then timed ones by start. Nothing here fetches or reads
 * a clock; a source calls it with the instant it ran.
 */

import { DEFAULT_AGENDA_DAYS } from './constants';
import { parseIcsEvents, type IcsEvent } from './ics';
import {
  addDaysWall,
  addMonthsWall,
  startOfWeekWall,
  type ParsedRrule,
} from './recurrence';
import {
  addDays,
  dateKey,
  dateKeyIn,
  daysBetween,
  formatTimeIn,
  instantOfWallTime,
  wallOfDate,
  wallTimeIn,
  type WallTime,
} from './timezone';

/** One calendar to read: its display name and its raw ICS text. */
export interface CalendarFeed {
  readonly name: string;
  readonly ics: string;
}

/** One occurrence, as the agenda lists it on one day. */
export interface AgendaEvent {
  readonly title: string;
  /** The feed it came from, shown beside it. */
  readonly calendar: string;
  readonly allDay: boolean;
  /** `All day`, the local `HH:MM`, or empty on the later days of a timed multi-day event. */
  readonly time: string;
  /** The local date it is listed under, `YYYY-MM-DD`. */
  readonly date: string;
  /** True on the second and later days of a multi-day event. */
  readonly continues: boolean;
  /** The occurrence's start and end instants (ms), for ordering and hashing. */
  readonly start: number;
  readonly end: number;
}

/** One day of the agenda. */
export interface AgendaDay {
  readonly date: string;
  /** `Today`, `Tomorrow`, or `Sat 17 Jan`. */
  readonly label: string;
  readonly events: readonly AgendaEvent[];
}

/** The agenda a widget renders, and the value the calendar source stores. */
export interface CalendarAgenda {
  /** The Settings timezone the wall-clock times are shown in. */
  readonly timezone: string;
  readonly days: readonly AgendaDay[];
  readonly asOfMinute?: number;
}

export interface BuildAgendaInput {
  readonly feeds: readonly CalendarFeed[];
  /** The Settings timezone, e.g. `Europe/London`. */
  readonly timezone: string;
  /** The instant "today" is measured from. */
  readonly now: Date;
  /** How many days to cover, starting with today; defaults to 4. */
  readonly days?: number;
}

/** The most days an agenda may cover. */
const MAX_AGENDA_DAYS = 14;

const AS_OF_STEP_MINUTES = 15;

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
const MONTHS = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

/** A safety bound on recurrence expansion. */
const MAX_OCCURRENCES = 20_000;

/** Merges every feed into one agenda for today and the next `days`. */
export function buildAgenda(input: BuildAgendaInput): CalendarAgenda {
  const { timezone } = input;
  const days = clampDays(input.days ?? DEFAULT_AGENDA_DAYS);
  const today = dateKeyIn(input.now, timezone);

  const dateKeys: string[] = [];
  for (let offset = 0; offset < days; offset += 1) {
    dateKeys.push(addDays(today, offset));
  }

  const windowEndDate = addDays(today, days);
  const windowStart = instantOfWallTime(wallOfDate(today), timezone);
  const windowEnd = instantOfWallTime(wallOfDate(windowEndDate), timezone);

  const eventsByDate = new Map<string, AgendaEvent[]>(
    dateKeys.map((key) => [key, []]),
  );

  for (const feed of input.feeds) {
    for (const event of parseIcsEvents(feed.ics, timezone, feed.name)) {
      for (const occurrence of occurrenceStream(event, timezone, windowEndDate, windowEnd)) {
        if (!overlapsWindow(occurrence, today, windowEndDate, windowStart, windowEnd)) {
          continue;
        }
        for (const key of coveredDates(occurrence)) {
          eventsByDate.get(key)?.push(agendaEvent(occurrence, key, timezone));
        }
      }
    }
  }

  const wall = wallTimeIn(input.now, timezone);
  const asOfMinute = Math.floor((wall.hour * 60 + wall.minute) / AS_OF_STEP_MINUTES) * AS_OF_STEP_MINUTES;

  return {
    timezone,
    asOfMinute,
    days: dateKeys.map((key) => ({
      date: key,
      label: dayLabel(key, today),
      events: sortEvents(eventsByDate.get(key) ?? []),
    })),
  };
}

/** One occurrence of an event: a start and end instant and their display dates. */
interface Occurrence {
  readonly title: string;
  readonly calendar: string;
  readonly allDay: boolean;
  readonly start: Date;
  readonly end: Date;
  /** The local date the occurrence starts on. */
  readonly startDate: string;
  /** The last local date it covers (inclusive). */
  readonly endDate: string;
}

/** How long an occurrence lasts, in the form its kind uses. */
interface EventSpan {
  readonly allDay: boolean;
  readonly durationDays: number;
  readonly durationMs: number;
}

function* occurrenceStream(
  event: IcsEvent,
  timezone: string,
  windowEndDate: string,
  windowEnd: Date,
): Generator<Occurrence> {
  const span = eventSpan(event, timezone);

  if (event.rrule === null) {
    yield occurrenceAt(event, baseWall(event), span, timezone);
    return;
  }

  const base = baseWall(event);
  const until = resolveUntil(event, timezone);
  let produced = 0;
  let iterations = 0;

  for (const wall of candidateWalls(base, event.rrule)) {
    iterations += 1;
    if (iterations > MAX_OCCURRENCES) {
      return;
    }
    // A weekly BYDAY rule can name days earlier in the first week; those are
    // before DTSTART and are neither listed nor counted.
    if (compareWall(wall, base) < 0) {
      continue;
    }
    const occurrence = occurrenceAt(event, wall, span, timezone);
    if (pastWindow(occurrence, windowEndDate, windowEnd)) {
      return;
    }
    if (until !== null && occurrence.start.getTime() > until.getTime()) {
      return;
    }
    produced += 1;
    if (event.rrule.count !== null && produced > event.rrule.count) {
      return;
    }
    yield occurrence;
  }
}

/** The instant an `RRULE`'s `UNTIL` bounds occurrences at, or null. */
function resolveUntil(event: IcsEvent, timezone: string): Date | null {
  const raw = event.rrule?.until;
  if (raw === undefined || raw === null) {
    return null;
  }
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/i.exec(
    raw.trim(),
  );
  if (match === null) {
    return null;
  }
  const hasTime = match[4] !== undefined;
  const wall: WallTime = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: hasTime ? Number(match[4]) : 0,
    minute: hasTime ? Number(match[5]) : 0,
    second: hasTime ? Number(match[6]) : 0,
  };
  if (!hasTime) {
    // A date-only UNTIL includes that day: it ends at the next midnight.
    const end = instantOfWallTime(wallOfDate(addDays(dateKey(wall), 1)), timezone);
    return new Date(end.getTime() - 1);
  }
  const tz = match[7]
    ? 'UTC'
    : event.start.kind === 'date-time'
      ? event.start.tz
      : timezone;
  return instantOfWallTime(wall, tz);
}

function baseWall(event: IcsEvent): WallTime {
  return event.start.kind === 'date'
    ? wallOfDate(event.start.date)
    : event.start.wall;
}

function eventSpan(event: IcsEvent, timezone: string): EventSpan {
  if (event.start.kind === 'date') {
    const endDate =
      event.end?.kind === 'date'
        ? event.end.date
        : addDays(event.start.date, Math.max(1, event.durationDays ?? 1));
    return {
      allDay: true,
      durationDays: Math.max(1, daysBetween(event.start.date, endDate)),
      durationMs: 0,
    };
  }

  const start = instantOfWallTime(event.start.wall, event.start.tz);
  let end = start;
  if (event.end?.kind === 'date-time') {
    end = instantOfWallTime(event.end.wall, event.end.tz);
  } else if (event.durationMs !== null && event.durationMs > 0) {
    end = new Date(start.getTime() + event.durationMs);
  }
  return {
    allDay: false,
    durationDays: 0,
    durationMs: Math.max(0, end.getTime() - start.getTime()),
  };
}

/** The occurrence whose start is the wall clock `wall`. */
function occurrenceAt(
  event: IcsEvent,
  wall: WallTime,
  span: EventSpan,
  timezone: string,
): Occurrence {
  if (span.allDay) {
    const startDate = dateKey(wall);
    const endDate = addDays(startDate, span.durationDays);
    return {
      title: event.summary,
      calendar: event.calendar,
      allDay: true,
      start: instantOfWallTime(wallOfDate(startDate), timezone),
      end: instantOfWallTime(wallOfDate(endDate), timezone),
      startDate,
      endDate,
    };
  }

  const tz = event.start.kind === 'date-time' ? event.start.tz : timezone;
  const start = instantOfWallTime(wall, tz);
  const end = new Date(start.getTime() + span.durationMs);
  const startDate = dateKeyIn(start, timezone);
  const endDate =
    end.getTime() > start.getTime()
      ? dateKeyIn(new Date(end.getTime() - 1), timezone)
      : startDate;
  return {
    title: event.summary,
    calendar: event.calendar,
    allDay: false,
    start,
    end,
    startDate,
    endDate,
  };
}

/** Candidate wall clocks a rule names, in chronological order (unbounded). */
function* candidateWalls(base: WallTime, rule: ParsedRrule): Generator<WallTime> {
  const step = Math.max(1, rule.interval);

  switch (rule.freq) {
    case 'DAILY': {
      for (let index = 0; ; index += 1) {
        yield addDaysWall(base, index * step);
      }
      return;
    }
    case 'WEEKLY': {
      if (rule.byDay === null) {
        for (let index = 0; ; index += 1) {
          yield addDaysWall(base, index * 7 * step);
        }
        return;
      }
      const weekStart = startOfWeekWall(base);
      for (let week = 0; ; week += 1) {
        for (const day of rule.byDay) {
          yield addDaysWall(weekStart, week * 7 * step + ((day + 6) % 7));
        }
      }
      return;
    }
    case 'MONTHLY': {
      for (let index = 0; ; index += 1) {
        yield addMonthsWall(base, index * step);
      }
      return;
    }
    case 'YEARLY': {
      for (let index = 0; ; index += 1) {
        yield addMonthsWall(base, index * 12 * step);
      }
      return;
    }
  }
}

/** The local dates an occurrence is listed under. */
function coveredDates(occurrence: Occurrence): string[] {
  const dates: string[] = [];
  let cursor = occurrence.startDate;
  // All-day: DTEND is exclusive; timed: through the last date it touches.
  const last = occurrence.allDay
    ? addDays(occurrence.endDate, -1)
    : maxDate(occurrence.startDate, occurrence.endDate);
  while (cursor <= last) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

function overlapsWindow(
  occurrence: Occurrence,
  windowStartDate: string,
  windowEndDate: string,
  windowStart: Date,
  windowEnd: Date,
): boolean {
  if (occurrence.allDay) {
    return (
      occurrence.startDate < windowEndDate && occurrence.endDate > windowStartDate
    );
  }
  const effectiveEnd =
    occurrence.end.getTime() > occurrence.start.getTime()
      ? occurrence.end
      : new Date(occurrence.start.getTime() + 1);
  return occurrence.start < windowEnd && effectiveEnd > windowStart;
}

function pastWindow(
  occurrence: Occurrence,
  windowEndDate: string,
  windowEnd: Date,
): boolean {
  return occurrence.allDay
    ? occurrence.startDate >= windowEndDate
    : occurrence.start >= windowEnd;
}

function agendaEvent(
  occurrence: Occurrence,
  date: string,
  timezone: string,
): AgendaEvent {
  const firstDay = date === occurrence.startDate;
  return {
    title: occurrence.title,
    calendar: occurrence.calendar,
    allDay: occurrence.allDay,
    time: occurrence.allDay
      ? 'All day'
      : firstDay
        ? formatTimeIn(occurrence.start, timezone)
        : '',
    date,
    continues: !firstDay,
    start: occurrence.start.getTime(),
    end: occurrence.end.getTime(),
  };
}

/** All-day events first (by title), then timed events by start. */
function sortEvents(events: readonly AgendaEvent[]): AgendaEvent[] {
  return [...events].sort((a, b) => {
    if (a.allDay !== b.allDay) {
      return a.allDay ? -1 : 1;
    }
    if (!a.allDay && a.start !== b.start) {
      return a.start - b.start;
    }
    return compareText(a.title, b.title) || compareText(a.calendar, b.calendar);
  });
}

function dayLabel(date: string, today: string): string {
  if (date === today) {
    return 'Today';
  }
  if (date === addDays(today, 1)) {
    return 'Tomorrow';
  }
  return shortDateLabel(date);
}

export function shortDateLabel(date: string): string {
  const [, month, day] = date.split('-').map(Number);
  const weekday = WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()];
  return `${weekday} ${day} ${MONTHS[month - 1]}`;
}

function compareWall(a: WallTime, b: WallTime): number {
  return (
    a.year - b.year ||
    a.month - b.month ||
    a.day - b.day ||
    a.hour - b.hour ||
    a.minute - b.minute ||
    a.second - b.second
  );
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function maxDate(a: string, b: string): string {
  return a > b ? a : b;
}

function clampDays(days: number): number {
  if (!Number.isFinite(days)) {
    return DEFAULT_AGENDA_DAYS;
  }
  return Math.min(MAX_AGENDA_DAYS, Math.max(1, Math.trunc(days)));
}
