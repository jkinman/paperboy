interface LocalDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

export interface WeekBounds {
  readonly start: Date;
  readonly reset: Date;
}

export function weekBounds(timezone: string, now: Date): WeekBounds {
  const today = localDate(now, timezone);
  const weekday = mondayIndex(today);
  const monday = addDays(today, -weekday);
  const nextMonday = addDays(monday, 7);
  return {
    start: zonedTimeToUtc(monday, timezone),
    reset: zonedTimeToUtc(nextMonday, timezone),
  };
}

function localDate(instant: Date, timezone: string): LocalDate {
  const parts = zonedParts(instant, timezone);
  return { year: parts.year, month: parts.month, day: parts.day };
}

function mondayIndex(date: LocalDate): number {
  const day = new Date(
    Date.UTC(date.year, date.month - 1, date.day),
  ).getUTCDay();
  return (day + 6) % 7;
}

function addDays(date: LocalDate, days: number): LocalDate {
  const shifted = new Date(
    Date.UTC(date.year, date.month - 1, date.day + days),
  );
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function zonedTimeToUtc(date: LocalDate, timezone: string): Date {
  const guess = Date.UTC(date.year, date.month - 1, date.day);
  const firstPass = guess - zoneOffsetMs(guess, timezone);
  const secondPass = guess - zoneOffsetMs(firstPass, timezone);
  return new Date(secondPass);
}

function zoneOffsetMs(utcMs: number, timezone: string): number {
  const parts = zonedParts(new Date(utcMs), timezone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - utcMs;
}

interface ZonedParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

function zonedParts(instant: Date, timezone: string): ZonedParts {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = format.formatToParts(instant);
  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
  };
}
