import type { WallTime } from './timezone';

export type RecurrenceFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface ParsedRrule {
  readonly freq: RecurrenceFrequency;
  readonly interval: number;
  readonly count: number | null;
  readonly until: string | null;
  readonly byDay: readonly number[] | null;
}

const FREQUENCIES: readonly RecurrenceFrequency[] = [
  'DAILY',
  'WEEKLY',
  'MONTHLY',
  'YEARLY',
];

const WEEKDAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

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

export function addMonthsWall(wall: WallTime, months: number): WallTime {
  const total = wall.year * 12 + (wall.month - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const day = Math.min(wall.day, daysInMonth(year, month));
  return { ...wall, year, month, day };
}

export function weekdayOf(wall: WallTime): number {
  return new Date(Date.UTC(wall.year, wall.month - 1, wall.day)).getUTCDay();
}

export function startOfWeekWall(wall: WallTime): WallTime {
  return addDaysWall(wall, -((weekdayOf(wall) + 6) % 7));
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}
