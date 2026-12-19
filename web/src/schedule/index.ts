/**
 * The schedule module: weekly rules that pick a rotation, and the quiet-hours
 * window that shows a night layout (web/SPEC.md → Schedule, → Quiet hours).
 *
 * `store.ts` is the deep module over the two tables; `evaluate.ts` answers the
 * device's questions — which rotation is active, whether quiet hours are open
 * and when they end — in the owner's timezone. The device state machine and the
 * Schedules and Settings screens import from `../schedule` rather than reaching
 * inside.
 */

export {
  createQuietHours,
  createSchedule,
  getSchedule,
  listQuietHours,
  listSchedules,
  removeQuietHours,
  removeSchedule,
} from './store';
export type {
  NewQuietHours,
  NewSchedule,
  QuietHoursRecord,
  ScheduleRecord,
} from './store';

export {
  activeQuietHours,
  activeSchedule,
  instantAtLocal,
  quietHoursNextPollSeconds,
  readZonedTime,
  windowContains,
  windowEndsAt,
} from './evaluate';
export type { ActiveQuietHours, ZonedTime } from './evaluate';

export {
  dayBit,
  EVERY_DAY,
  includesDay,
  MINUTES_PER_DAY,
  WEEKDAY_LABELS,
  WEEKDAYS,
  WEEKEND,
} from './types';
export type { DayMask, TimeWindow, Weekday } from './types';
