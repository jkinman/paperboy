/**
 * Timezone conversion for the calendar (web/SPEC.md → Widgets → calendar:
 * "all-day and timed events … in the configured timezone").
 *
 * An ICS file gives a wall-clock time; the panel shows that same wall clock in
 * the owner's **Settings** timezone. Two primitives do the work: read an instant
 * as a wall clock in a zone, and turn a wall clock in a zone back into an
 * instant. The second is what keeps a recurring 09:00 at 09:00 across a DST
 * change: the wall time is constant, and only the instant behind it moves.
 *
 * All arithmetic is done on calendar dates through `Date.UTC`, so a day is
 * always 24 hours and DST never shifts a date.
 */

/** A wall-clock reading: a date and time as a person would read a clock. */
export interface WallTime {
  readonly year: number;
  /** 1..12. */
  readonly month: number;
  /** 1..31. */
  readonly day: number;
  /** 0..23. */
  readonly hour: number;
  /** 0..59. */
  readonly minute: number;
  /** 0..59. */
  readonly second: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function wallFormatter(timezone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timezone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatters.set(timezone, formatter);
  }
  return formatter;
}

/** The wall-clock reading of `instant` in `timezone`. */
export function wallTimeIn(instant: Date, timezone: string): WallTime {
  const parts = wallFormatter(timezone).formatToParts(instant);
  return {
    year: readPart(parts, 'year'),
    month: readPart(parts, 'month'),
    day: readPart(parts, 'day'),
    hour: readPart(parts, 'hour'),
    minute: readPart(parts, 'minute'),
    second: readPart(parts, 'second'),
  };
}

/** `YYYY-MM-DD` for a wall clock. */
export function dateKey(wall: WallTime): string {
  return `${pad(wall.year, 4)}-${pad(wall.month, 2)}-${pad(wall.day, 2)}`;
}

/** The local date of `instant` in `timezone`, as `YYYY-MM-DD`. */
export function dateKeyIn(instant: Date, timezone: string): string {
  return dateKey(wallTimeIn(instant, timezone));
}

/** The local `HH:MM` of `instant` in `timezone`. */
export function formatTimeIn(instant: Date, timezone: string): string {
  const wall = wallTimeIn(instant, timezone);
  return `${pad(wall.hour, 2)}:${pad(wall.minute, 2)}`;
}

/**
 * The instant at which the clock in `timezone` reads `wall`. It starts from the
 * naive UTC reading and corrects by the zone's offset, twice, so an offset that
 * changes across a DST boundary settles (a wall time inside the skipped hour
 * resolves to the nearest instant).
 */
export function instantOfWallTime(wall: WallTime, timezone: string): Date {
  const naive = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
  );
  let timestamp = naive;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const offset = offsetMs(new Date(timestamp), timezone);
    const corrected = naive - offset;
    if (corrected === timestamp) {
      break;
    }
    timestamp = corrected;
  }
  return new Date(timestamp);
}

/** A date at midnight, as a wall clock. */
export function wallOfDate(date: string, hour = 0): WallTime {
  const [year, month, day] = splitDate(date);
  return { year, month, day, hour, minute: 0, second: 0 };
}

/** `date` shifted by whole days, as `YYYY-MM-DD` (DST-safe). */
export function addDays(date: string, days: number): string {
  const [year, month, day] = splitDate(date);
  const shifted = new Date(Date.UTC(year, month - 1, day) + days * 86_400_000);
  return `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1, 2)}-${pad(shifted.getUTCDate(), 2)}`;
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  const [fromYear, fromMonth, fromDay] = splitDate(from);
  const [toYear, toMonth, toDay] = splitDate(to);
  return Math.round(
    (Date.UTC(toYear, toMonth - 1, toDay) - Date.UTC(fromYear, fromMonth - 1, fromDay)) /
      86_400_000,
  );
}

/** The zone's offset from UTC at `instant`, in milliseconds. */
function offsetMs(instant: Date, timezone: string): number {
  const wall = wallTimeIn(instant, timezone);
  const asUtc = Date.UTC(
    wall.year,
    wall.month - 1,
    wall.day,
    wall.hour,
    wall.minute,
    wall.second,
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

function readPart(
  parts: readonly Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): number {
  const part = parts.find((candidate) => candidate.type === type);
  return part === undefined ? 0 : Number(part.value);
}

function splitDate(date: string): [number, number, number] {
  const [year, month, day] = date.split('-').map(Number);
  return [year, month, day];
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}
