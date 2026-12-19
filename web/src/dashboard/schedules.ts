/**
 * The Schedules and Settings screens' server-side module (web/SPEC.md →
 * Dashboard screens → Schedules, Settings, → Schedule, → Quiet hours).
 *
 * Like the Rotations page module, this is the dashboard-facing face of the
 * schedule store: it lists the small shapes the pages render and wraps the
 * writes. It takes the database and the clock as arguments, so tests drive it
 * against an in-memory database and a fake clock, then poll as a device to see
 * the effect.
 */

import type { Db } from '../db/client';
import {
  WEEKDAY_LABELS,
  createQuietHours as createQuietHoursInStore,
  createSchedule as createScheduleInStore,
  listQuietHours as listQuietHoursInStore,
  listSchedules as listSchedulesInStore,
  removeQuietHours as removeQuietHoursInStore,
  removeSchedule as removeScheduleInStore,
  type DayMask,
  type TimeWindow,
} from '../schedule';
import { listLayoutOptions, listRotations } from './rotations';

/** A schedule as the screen shows it. */
export interface ScheduleView extends TimeWindow {
  readonly id: string;
  readonly name: string;
  readonly rotationId: string;
  readonly rotationName: string;
}

/** A quiet-hours window as the screen shows it. */
export interface QuietHoursView extends TimeWindow {
  readonly id: string;
  readonly name: string;
  readonly layoutId: string;
  readonly layoutName: string;
}

/** What the new-schedule form submits. */
export interface NewScheduleInput extends TimeWindow {
  readonly name: string;
  readonly rotationId: string;
}

/** What the new-quiet-hours form submits. */
export interface NewQuietHoursInput extends TimeWindow {
  readonly name: string;
  readonly layoutId: string;
}

/** Every schedule, oldest first, with the name of the rotation it selects. */
export async function listScheduleViews(db: Db): Promise<ScheduleView[]> {
  const [rules, rotations] = await Promise.all([
    listSchedulesInStore(db),
    listRotations(db),
  ]);
  const names = new Map(rotations.map((rotation) => [rotation.id, rotation.name]));
  return rules.map((rule) => ({
    id: rule.id,
    name: rule.name,
    rotationId: rule.rotationId,
    rotationName: names.get(rule.rotationId) ?? 'Unknown rotation',
    days: rule.days,
    startMinute: rule.startMinute,
    endMinute: rule.endMinute,
  }));
}

/** Every quiet-hours window, oldest first, with its night layout's name. */
export async function listQuietHoursViews(db: Db): Promise<QuietHoursView[]> {
  const [rules, layouts] = await Promise.all([
    listQuietHoursInStore(db),
    listLayoutOptions(db),
  ]);
  const names = new Map(layouts.map((layout) => [layout.id, layout.name]));
  return rules.map((rule) => ({
    id: rule.id,
    name: rule.name,
    layoutId: rule.layoutId,
    layoutName: names.get(rule.layoutId) ?? 'Unknown layout',
    days: rule.days,
    startMinute: rule.startMinute,
    endMinute: rule.endMinute,
  }));
}

/** Creates a schedule that selects `rotationId` in its window. */
export async function createSchedule(
  db: Db,
  input: NewScheduleInput,
  now: Date,
): Promise<ScheduleView> {
  const rule = await createScheduleInStore(
    db,
    {
      name: input.name,
      rotationId: input.rotationId,
      days: input.days,
      startMinute: input.startMinute,
      endMinute: input.endMinute,
    },
    now,
  );
  const rotation = (await listRotations(db)).find(
    (candidate) => candidate.id === rule.rotationId,
  );
  return {
    id: rule.id,
    name: rule.name,
    rotationId: rule.rotationId,
    rotationName: rotation?.name ?? 'Unknown rotation',
    days: rule.days,
    startMinute: rule.startMinute,
    endMinute: rule.endMinute,
  };
}

/** Deletes a schedule. Returns whether one was removed. */
export async function removeSchedule(db: Db, id: string): Promise<boolean> {
  return removeScheduleInStore(db, id);
}

/** Creates a quiet-hours window that shows `layoutId`. */
export async function createQuietHours(
  db: Db,
  input: NewQuietHoursInput,
  now: Date,
): Promise<QuietHoursView> {
  const rule = await createQuietHoursInStore(
    db,
    {
      name: input.name,
      layoutId: input.layoutId,
      days: input.days,
      startMinute: input.startMinute,
      endMinute: input.endMinute,
    },
    now,
  );
  const layout = (await listLayoutOptions(db)).find(
    (candidate) => candidate.id === rule.layoutId,
  );
  return {
    id: rule.id,
    name: rule.name,
    layoutId: rule.layoutId,
    layoutName: layout?.name ?? 'Unknown layout',
    days: rule.days,
    startMinute: rule.startMinute,
    endMinute: rule.endMinute,
  };
}

/** Deletes a quiet-hours window. Returns whether one was removed. */
export async function removeQuietHours(db: Db, id: string): Promise<boolean> {
  return removeQuietHoursInStore(db, id);
}

/**
 * A `<input type="time">` value (`HH:MM`) as minutes from midnight, or null
 * when it does not parse.
 */
export function parseTimeOfDay(raw: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (match === null) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    return null;
  }
  return hour * 60 + minute;
}

/** A minutes-from-midnight value as a `HH:MM` field value. */
export function formatTimeOfDay(minutes: number): string {
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** "Mon–Fri 08:00–18:00", or every day when all seven are ticked. */
export function describeTimeWindow(window: TimeWindow): string {
  const days = WEEKDAY_LABELS.filter(
    (_label, day) => (window.days & (1 << day)) !== 0,
  );
  const dayLabel =
    days.length === 7 ? 'Every day' : days.length === 0 ? 'No days' : days.join(', ');
  return `${dayLabel} ${formatTimeOfDay(window.startMinute)}–${formatTimeOfDay(
    window.endMinute,
  )}`;
}

/** Ticked weekday checkboxes (values `0`…`6`) as a day mask. */
export function parseDays(values: readonly string[]): DayMask {
  let days = 0;
  for (const value of values) {
    const day = Number(value);
    if (Number.isInteger(day) && day >= 0 && day <= 6) {
      days |= 1 << day;
    }
  }
  return days;
}
