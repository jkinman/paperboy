/**
 * The quiet-hours module: the weekly windows that show a night layout
 * (web/SPEC.md → Quiet hours).
 *
 * `store.ts` is the deep module over the `quiet_hours` table; `evaluate.ts`
 * answers the device's questions — whether quiet hours are open and when they
 * end — in the owner's timezone. The device playback module and the Settings
 * screen import from `../quiet-hours` rather than reaching inside.
 */

export {
  createQuietHours,
  listQuietHours,
  removeQuietHours,
} from './store';
export type { NewQuietHours, QuietHoursRecord } from './store';

export {
  activeQuietHours,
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
