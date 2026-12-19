import { randomUUID } from 'node:crypto';

import { asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { quietHours, type QuietHoursRow } from '../db/schema';
import type { TimeWindow } from './types';

export interface QuietHoursRecord extends TimeWindow {
  readonly id: string;
  readonly name: string;
  readonly layoutId: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewQuietHours extends TimeWindow {
  readonly id?: string;
  readonly name: string;
  readonly layoutId: string;
}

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

export async function listQuietHours(db: Db): Promise<QuietHoursRecord[]> {
  const rows = await db
    .select()
    .from(quietHours)
    .orderBy(asc(quietHours.createdAt), asc(quietHours.id));
  return rows.map(toQuietHoursRecord);
}

export async function removeQuietHours(db: Db, id: string): Promise<boolean> {
  const removed = await db
    .delete(quietHours)
    .where(eq(quietHours.id, id))
    .returning({ id: quietHours.id });
  return removed.length > 0;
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
