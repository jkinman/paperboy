/**
 * The recurrence subset the calendar understands (RFC 5545 `RRULE`).
 *
 * Enumerating occurrences is spread over time: the agenda expands a rule from
 * its `DTSTART` until it passes the window, so the same wall clock recurs even
 * across a DST change. Only the parts a personal calendar actually uses are
 * supported — `FREQ` (daily, weekly, monthly, yearly), `INTERVAL`, `COUNT`,
 * `UNTIL` and `BYDAY` for weekly rules — and ordinal `BYDAY` (`1MO`) is read as
 * a plain weekday.
 */

import type { WallTime } from './timezone';

export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

/** A parsed `RRULE`, with `UNTIL` left raw until the event's zone is known. */
export interface ParsedRrule {
  readonly freq: RecurrenceFrequency;
  readonly interval: number;
  readonly count: number | null;
  /** The raw `UNTIL` value, or null; resolved against the event's zone later. */
  readonly until: string | null;
  /** Weekdays, 0 = Sunday .. 6 = Saturday, ascending; null when unrestricted. */
  readonly byDay: readonly number[] | null;
}

const FREQUENCIES: readonly RecurrenceFrequency[] = [
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'YEARLY',
];

const WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

/** Parses an `RRULE` value, or returns null when it is unsupported. */
export function parseRrule(value: string): ParsedRrule | null {
  const parts = new Map<string, string>();
  for (const segment of value.split(';')) {
    const eq = segment.indexOf('=');
    if (eq < 0) {
      continue;
    }
    parts.set(segment.slice(0, eq).toUpperCase(), segment.slice(eq + 1));
  }

  const freq = (parts.get('FREQ') ?? '').toUpperCase() as RecurrenceFrequency;
  if (!FREQUENCIES.includes(freq)) {
    return null;
  }

  const interval = Number(parts.get('INTERVAL') ?? '1');
  const count = Number(parts.get('COUNT') ?? '');
  const byDay = parseByDay(parts.get('BYDAY'));

  return {
    freq,
    interval: Number.isFinite(interval) && interval >= 1 ? Math.trunc(interval) : 1,
    count: Number.isFinite(count) && count >= 1 ? Math.trunc(count) : null,
    until: parts.get('UNTIL') ?? null,
    byDay,
  };
}

function parseByDay(value: string | undefined): number[] | null {
  if (value === undefined) {
    return null;
  }
  const days = new Set<number>();
  for (const token of value.split(',')) {
    const code = token.trim().toUpperCase().slice(-2);
    const index = WEEKDAY_CODES.indexOf(code as (typeof WEEKDAY_CODES)[number]);
    if (index >= 0) {
      days.add(index);
    }
  }
  return days.size === 0 ? null : [...days].sort((a, b) => a - b);
}

/** `wall` shifted by whole days. */
export function addDaysWall(wall: WallTime, days: number): WallTime {
  const shifted = new Date(
    Date.UTC(wall.year, wall.month - 1, wall.day) + days * 86_400_000,
  );
  return {
    ...wall,
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

/** `wall` shifted by whole months, clamping the day to the month's length. */
export function addMonthsWall(wall: WallTime, months: number): WallTime {
  const total = wall.year * 12 + (wall.month - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const day = Math.min(wall.day, daysInMonth(year, month));
  return { ...wall, year, month, day };
}

/** The Sunday-based weekday of `wall` (0 = Sunday). */
export function weekdayOf(wall: WallTime): number {
  return new Date(Date.UTC(wall.year, wall.month - 1, wall.day)).getUTCDay();
}

/** The Monday of `wall`'s week, at the same time of day. */
export function startOfWeekWall(wall: WallTime): WallTime {
  return addDaysWall(wall, -((weekdayOf(wall) + 6) % 7));
}

/** How many days `month` has in `year`. */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
