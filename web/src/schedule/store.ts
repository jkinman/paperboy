/**
 * The schedule and quiet-hours store (web/SPEC.md → Schedule, → Quiet hours).
 *
 * A deep module behind a small interface: rules are weekly windows, with the
 * rotation a matching schedule selects or the night layout quiet hours show.
 * The device state machine reads them; the Schedules and Settings screens write
 * them. All writes take the clock as an argument, so tests stay off the wall
 * clock.
 */

import { randomUUID } from 'node:crypto';

import { asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import {
  quietHours,
  schedules,
  type QuietHoursRow,
  type ScheduleRow,
} from '../db/schema';
import type { TimeWindow } from './types';

/** A schedule as the store reads and writes it. */
export interface ScheduleRecord extends TimeWindow {
  readonly id: string;
  readonly name: string;
  /** The rotation this rule selects while its window is open. */
  readonly rotationId: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** A schedule to create; the id defaults to a random one. */
export interface NewSchedule extends TimeWindow {
  readonly id?: string;
  readonly name: string;
  readonly rotationId: string;
}

/** Quiet hours as the store reads and writes them. */
export interface QuietHoursRecord extends TimeWindow {
  readonly id: string;
  readonly name: string;
  /** The night layout the panel rests on while the window is open. */
  readonly layoutId: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Quiet hours to create; the id defaults to a random one. */
export interface NewQuietHours extends TimeWindow {
  readonly id?: string;
  readonly name: string;
  readonly layoutId: string;
}

/** Inserts a schedule and returns it. */
export async function createSchedule(
  db: Db,
  schedule: NewSchedule,
  now: Date,
): Promise<ScheduleRecord> {
  const values = {
    id: schedule.id ?? `schedule_${randomUUID()}`,
    name: schedule.name,
    rotationId: schedule.rotationId,
    days: schedule.days,
    startMinute: schedule.startMinute,
    endMinute: schedule.endMinute,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(schedules).values(values);
  return values;
}

/** Every schedule, oldest first (ties broken by id, so the order is stable). */
export async function listSchedules(db: Db): Promise<ScheduleRecord[]> {
  const rows = await db
    .select()
    .from(schedules)
    .orderBy(asc(schedules.createdAt), asc(schedules.id));
  return rows.map(toScheduleRecord);
}

/** One schedule, or null when there is none with that id. */
export async function getSchedule(
  db: Db,
  id: string,
): Promise<ScheduleRecord | null> {
  const rows = await db
    .select()
    .from(schedules)
    .where(eq(schedules.id, id))
    .limit(1);
  const row = rows[0];
  return row === undefined ? null : toScheduleRecord(row);
}

/** Deletes a schedule. Returns whether one was removed. */
export async function removeSchedule(db: Db, id: string): Promise<boolean> {
  const removed = await db
    .delete(schedules)
    .where(eq(schedules.id, id))
    .returning({ id: schedules.id });
  return removed.length > 0;
}

/** Inserts a quiet-hours window and returns it. */
export async function createQuietHours(
  db: Db,
  quiet: NewQuietHours,
  now: Date,
): Promise<QuietHoursRecord> {
  const values = {
    id: quiet.id ?? `quiet_${randomUUID()}`,
    name: quiet.name,
    layoutId: quiet.layoutId,
    days: quiet.days,
    startMinute: quiet.startMinute,
    endMinute: quiet.endMinute,
    createdAt: now,
    updatedAt: now,
  };
  await db.insert(quietHours).values(values);
  return values;
}

/** Every quiet-hours window, oldest first. */
export async function listQuietHours(db: Db): Promise<QuietHoursRecord[]> {
  const rows = await db
    .select()
    .from(quietHours)
    .orderBy(asc(quietHours.createdAt), asc(quietHours.id));
  return rows.map(toQuietHoursRecord);
}

/** Deletes a quiet-hours window. Returns whether one was removed. */
export async function removeQuietHours(db: Db, id: string): Promise<boolean> {
  const removed = await db
    .delete(quietHours)
    .where(eq(quietHours.id, id))
    .returning({ id: quietHours.id });
  return removed.length > 0;
}

function toScheduleRecord(row: ScheduleRow): ScheduleRecord {
  return {
    id: row.id,
    name: row.name,
    rotationId: row.rotationId,
    days: row.days,
    startMinute: row.startMinute,
    endMinute: row.endMinute,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toQuietHoursRecord(row: QuietHoursRow): QuietHoursRecord {
  return {
    id: row.id,
    name: row.name,
    layoutId: row.layoutId,
    days: row.days,
    startMinute: row.startMinute,
    endMinute: row.endMinute,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}
