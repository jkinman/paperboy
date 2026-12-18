/**
 * Schedule and quiet-hours evaluation (web/SPEC.md → Schedule, → Quiet hours).
 *
 * The owner writes rules in their own timezone ("weekdays 08–18", "quiet hours
 * 22:00–07:00"), so evaluation reads the wall clock in the configured IANA zone
 * first and only then compares minutes of the day. Everything here is a pure
 * function of `now` and the stored rules — apart from the rule reads themselves
 * — so a poll is deterministic under the injected clock, and no schedule state
 * is written just to answer "which layout now".
 */

import type { Db } from '../db/client';
import { readSettings } from '../settings/settings';
import {
  listQuietHours,
  listSchedules,
  type QuietHoursRecord,
  type ScheduleRecord,
} from './store';
import {
  includesDay,
  type TimeWindow,
  type Weekday,
} from './types';

/** The local calendar/time view of an instant in one timezone. */
export interface ZonedTime {
  readonly year: number;
  /** 1 = January … 12 = December. */
  readonly month: number;
  readonly day: number;
  /** 0 = Monday … 6 = Sunday. */
  readonly weekday: Weekday;
  /** Minutes since local midnight (0 … 1439). */
  readonly minutes: number;
}

/** A quiet-hours window that is open now, and when it closes. */
export interface ActiveQuietHours {
  readonly rule: QuietHoursRecord;
  /** The instant the window closes, in UTC. */
  readonly endsAt: Date;
  /** Whole-ish seconds from now until {@link endsAt}, at least 1. */
  readonly secondsUntilEnd: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

interface WallClock {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

/** The wall-clock reading of `at` in `timeZone`, from `Intl`. */
function wallClock(timeZone: string, at: Date): WallClock {
  const parts = formatterFor(timeZone).formatToParts(at);
  const value = (type: string): number => {
    const part = parts.find((candidate) => candidate.type === type);
    return part === undefined ? 0 : Number(part.value);
  };
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    // `h23` can still render midnight as 24 in some engines; fold it back.
    hour: value('hour') % 24,
    minute: value('minute'),
    second: value('second'),
  };
}

/** `timeZone`'s offset from UTC at `at`, in milliseconds (east is positive). */
function offsetMs(timeZone: string, at: Date): number {
  const wall = wallClock(timeZone, at);
  const asUtc = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
  );
  return asUtc - (at.getTime() - at.getMilliseconds());
}

/** The wall-clock reading of `now` in `timeZone`. */
export function readZonedTime(now: Date, timeZone: string): ZonedTime {
  const wall = wallClock(timeZone, now);
  const jsDay = new Date(
    Date.UTC(wall.year, wall.month - 1, wall.day),
  ).getUTCDay();
  return {
    year: wall.year,
    month: wall.month,
    day: wall.day,
    weekday: ((jsDay + 6) % 7) as Weekday,
    minutes: wall.hour * 60 + wall.minute,
  };
}

/**
 * The instant with this local wall-clock time in `timeZone`. The offset is read
 * twice so a value near a daylight-saving change still lands on the right side.
 */
export function instantAtLocal(
  timeZone: string,
  year: number,
  month: number,
  day: number,
  minutes: number,
): Date {
  const naive = Date.UTC(
    year,
    month - 1,
    day,
    Math.floor(minutes / 60),
    minutes % 60,
  );
  let instant = naive;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    instant = naive - offsetMs(timeZone, new Date(instant));
  }
  return new Date(instant);
}

/** Whether `window` is open at `zoned`; crossing windows check the day before. */
export function windowContains(window: TimeWindow, zoned: ZonedTime): boolean {
  if (window.startMinute === window.endMinute) {
    return false;
  }
  if (window.startMinute < window.endMinute) {
    return (
      includesDay(window.days, zoned.weekday) &&
      zoned.minutes >= window.startMinute &&
      zoned.minutes < window.endMinute
    );
  }
  const previous = ((zoned.weekday + 6) % 7) as Weekday;
  return (
    (includesDay(window.days, zoned.weekday) &&
      zoned.minutes >= window.startMinute) ||
    (includesDay(window.days, previous) && zoned.minutes < window.endMinute)
  );
}

/** The instant the open `window` that contains `zoned` closes. */
export function windowEndsAt(
  window: TimeWindow,
  zoned: ZonedTime,
  now: Date,
  timeZone: string,
): Date {
  const crosses = window.startMinute > window.endMinute;
  const endWeekday =
    crosses && zoned.minutes >= window.startMinute
      ? (((zoned.weekday + 1) % 7) as Weekday)
      : zoned.weekday;
  const daysAhead = (endWeekday - zoned.weekday + 7) % 7;
  const date = new Date(Date.UTC(zoned.year, zoned.month - 1, zoned.day));
  date.setUTCDate(date.getUTCDate() + daysAhead);

  let end = instantAtLocal(
    timeZone,
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    window.endMinute,
  );
  if (end.getTime() <= now.getTime()) {
    end = instantAtLocal(
      timeZone,
      date.getUTCFullYear(),
      date.getUTCMonth() + 1,
      date.getUTCDate() + 1,
      window.endMinute,
    );
  }
  return end;
}

/** The schedule whose window is open at `now`, or null when none is. */
export async function activeSchedule(
  db: Db,
  now: Date,
  timeZone: string,
): Promise<ScheduleRecord | null> {
  const rules = await listSchedules(db);
  const zoned = readZonedTime(now, timeZone);
  const matching = rules.filter((rule) => windowContains(rule, zoned));
  if (matching.length === 0) {
    return null;
  }
  // When two windows overlap, the one that opened most recently wins.
  matching.sort((a, b) => b.startMinute - a.startMinute);
  return matching[0]!;
}

/** The quiet-hours window open at `now`, with when it closes. */
export async function activeQuietHours(
  db: Db,
  now: Date,
  timeZone: string,
): Promise<ActiveQuietHours | null> {
  const rules = await listQuietHours(db);
  const zoned = readZonedTime(now, timeZone);
  const matching = rules.filter((rule) => windowContains(rule, zoned));
  if (matching.length === 0) {
    return null;
  }
  matching.sort((a, b) => b.startMinute - a.startMinute);
  const rule = matching[0]!;
  const endsAt = windowEndsAt(rule, zoned, now, timeZone);
  const secondsUntilEnd = Math.max(
    1,
    Math.ceil((endsAt.getTime() - now.getTime()) / 1000),
  );
  return { rule, endsAt, secondsUntilEnd };
}

/**
 * The `X-Paperboy-Next` while quiet hours are open: the seconds until they end.
 * Null when they are not, so the caller keeps the normal minute.
 */
export async function quietHoursNextPollSeconds(
  db: Db,
  now: Date,
): Promise<number | null> {
  const settings = await readSettings(db);
  const active = await activeQuietHours(db, now, settings.timezone);
  return active === null ? null : active.secondsUntilEnd;
}
