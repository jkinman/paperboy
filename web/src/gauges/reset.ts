/**
 * Weekly reset boundaries in the owner's timezone (web/SPEC.md → Gauges: "a
 * balance with a weekly budget behaves like an allowance that resets on
 * Monday").
 *
 * A budget resets at **Monday 00:00 in the Settings timezone**, so the boundary
 * is a wall-clock instant, not a fixed UTC offset: across a daylight-saving
 * change, Monday midnight is an hour earlier or later in UTC. These helpers use
 * `Intl` (no date library) to find the local calendar date and convert a local
 * midnight back to an instant.
 */

/** A civil date, with no time zone attached. */
interface LocalDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** The start of the current week and of the next one, in `timezone`. */
export interface WeekBounds {
  /** The most recent Monday 00:00 at or before `now`. */
  readonly start: Date;
  /** The next Monday 00:00, when the week's budget refills. */
  readonly reset: Date;
}

/** The Monday-to-Monday bounds covering `now`, evaluated in `timezone`. */
export function weekBounds(timezone: string, now: Date): WeekBounds {
  const today = localDate(now, timezone);
  const weekday = mondayIndex(today); // Monday = 0 … Sunday = 6
  const monday = addDays(today, -weekday);
  const nextMonday = addDays(monday, 7);
  return {
    start: zonedTimeToUtc(monday, timezone),
    reset: zonedTimeToUtc(nextMonday, timezone),
  };
}

/** The calendar date of `instant` in `timezone`. */
function localDate(instant: Date, timezone: string): LocalDate {
  const parts = zonedParts(instant, timezone);
  return { year: parts.year, month: parts.month, day: parts.day };
}

/** 0 for Monday … 6 for Sunday, from a civil date. */
function mondayIndex(date: LocalDate): number {
  const day = new Date(
    Date.UTC(date.year, date.month - 1, date.day),
  ).getUTCDay();
  return (day + 6) % 7;
}

/** Shifts a civil date by whole days. */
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

/** The instant of `date` at local midnight in `timezone`. */
function zonedTimeToUtc(date: LocalDate, timezone: string): Date {
  const guess = Date.UTC(date.year, date.month - 1, date.day);
  // A wall-clock time can be off by an offset that itself depends on the
  // instant, so resolve it twice: the second pass uses the offset at the
  // first-pass instant.
  const firstPass = guess - zoneOffsetMs(guess, timezone);
  const secondPass = guess - zoneOffsetMs(firstPass, timezone);
  return new Date(secondPass);
}

/** The zone's offset from UTC, in milliseconds, at `utcMs`. */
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

/** The wall-clock fields of `instant` in `timezone`. */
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
