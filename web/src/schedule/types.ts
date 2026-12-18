/**
 * Schedule and quiet-hours vocabulary (web/SPEC.md → Schedule, → Quiet hours).
 *
 * A rule is a weekly window: which days it starts on and when it opens and
 * closes, in the owner's timezone. Weekdays are numbered 0 = Monday … 6 = Sunday
 * and carried as a bitmask, so a window's days are one small integer and the
 * dashboard can tick them as checkboxes.
 */

/** A weekday, 0 = Monday … 6 = Sunday (not JavaScript's Sunday-first order). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** A set of weekdays as a bitmask: bit 0 is Monday, bit 6 is Sunday. */
export type DayMask = number;

/** The one bit `day` contributes to a {@link DayMask}. */
export function dayBit(day: Weekday): DayMask {
  return 1 << day;
}

/** Monday through Friday. */
export const WEEKDAYS: DayMask =
  dayBit(0) | dayBit(1) | dayBit(2) | dayBit(3) | dayBit(4);

/** Saturday and Sunday. */
export const WEEKEND: DayMask = dayBit(5) | dayBit(6);

/** Every day of the week. */
export const EVERY_DAY: DayMask = WEEKDAYS | WEEKEND;

/** Whether `days` includes `day`. */
export function includesDay(days: DayMask, day: Weekday): boolean {
  return (days & dayBit(day)) !== 0;
}

/** Monday-first short labels, for the dashboard's day checkboxes. */
export const WEEKDAY_LABELS: readonly string[] = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
];

/** Minutes in a day; the exclusive upper bound on a time of day. */
export const MINUTES_PER_DAY = 24 * 60;

/** A weekly time window in the owner's timezone. */
export interface TimeWindow {
  /** The days the window starts on, as a {@link DayMask}. */
  readonly days: DayMask;
  /** Minutes from local midnight when the window opens (inclusive). */
  readonly startMinute: number;
  /**
   * Minutes from local midnight when the window closes (exclusive). A value at
   * or below `startMinute` means the window crosses midnight and runs into the
   * next day, e.g. 22:00–07:00.
   */
  readonly endMinute: number;
}
