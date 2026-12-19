import type { Db } from '../db/client';
import { readSettings } from '../settings/settings';
import { listQuietHours, type QuietHoursRecord } from './store';
import { includesDay, type TimeWindow, type Weekday } from './types';

export interface ZonedTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly weekday: Weekday;
  readonly minutes: number;
}

export interface ActiveQuietHours {
  readonly window: QuietHoursRecord;
  readonly endsAt: Date;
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
    hour: value('hour') % 24,
    minute: value('minute'),
    second: value('second'),
  };
}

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

export async function activeQuietHours(
  db: Db,
  now: Date,
  timeZone: string,
): Promise<ActiveQuietHours | null> {
  const windows = await listQuietHours(db);
  const zoned = readZonedTime(now, timeZone);
  const matching = windows.filter((window) => windowContains(window, zoned));
  if (matching.length === 0) {
    return null;
  }
  matching.sort((a, b) => b.startMinute - a.startMinute);
  const window = matching[0]!;
  const endsAt = windowEndsAt(window, zoned, now, timeZone);
  const secondsUntilEnd = Math.max(
    1,
    Math.ceil((endsAt.getTime() - now.getTime()) / 1000),
  );
  return { window, endsAt, secondsUntilEnd };
}

export async function quietHoursNextPollSeconds(
  db: Db,
  now: Date,
): Promise<number | null> {
  const settings = await readSettings(db);
  const active = await activeQuietHours(db, now, settings.timezone);
  return active === null ? null : active.secondsUntilEnd;
}
