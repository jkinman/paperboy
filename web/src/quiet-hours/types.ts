export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export type DayMask = number;

export function dayBit(day: Weekday): DayMask {
  return 1 << day;
}

export const WEEKDAYS: DayMask =
  dayBit(0) | dayBit(1) | dayBit(2) | dayBit(3) | dayBit(4);

export const WEEKEND: DayMask = dayBit(5) | dayBit(6);

export const EVERY_DAY: DayMask = WEEKDAYS | WEEKEND;

export function includesDay(days: DayMask, day: Weekday): boolean {
  return (days & dayBit(day)) !== 0;
}

export const WEEKDAY_LABELS: readonly string[] = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
];

export const MINUTES_PER_DAY = 24 * 60;

export interface TimeWindow {
  readonly days: DayMask;
  readonly startMinute: number;
  readonly endMinute: number;
}
