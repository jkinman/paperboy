import { eq } from 'drizzle-orm';
import type { Status } from 'protocol';

import type { Db } from '../db/client';
import { devices, type DeviceRow } from '../db/schema';
import { hashToken } from './tokens';

export type DeviceRecord = DeviceRow;

export async function findDeviceByToken(
  db: Db,
  token: string,
): Promise<DeviceRecord | null> {
  const rows = await db
    .select()
    .from(devices)
    .where(eq(devices.tokenHash, hashToken(token)))
    .limit(1);
  return rows[0] ?? null;
}

export async function findDeviceById(
  db: Db,
  id: string,
): Promise<DeviceRecord | null> {
  const rows = await db
    .select()
    .from(devices)
    .where(eq(devices.id, id))
    .limit(1);
  return rows[0] ?? null;
}

export async function recordDevicePoll(
  db: Db,
  id: string,
  at: Date,
  nextPollSeconds: number,
): Promise<void> {
  await db
    .update(devices)
    .set({ lastSeenAt: at, nextPollSeconds })
    .where(eq(devices.id, id));
}

export async function recordDeviceStatus(
  db: Db,
  id: string,
  status: Status,
  at: Date,
): Promise<void> {
  await db
    .update(devices)
    .set({ lastStatus: status, lastStatusAt: at })
    .where(eq(devices.id, id));
}

export async function setDeviceBadge(
  db: Db,
  id: string,
  badge: boolean,
): Promise<void> {
  await db.update(devices).set({ badge }).where(eq(devices.id, id));
}

export async function setDeviceDwell(
  db: Db,
  id: string,
  dwellSeconds: number,
): Promise<boolean> {
  const updated = await db
    .update(devices)
    .set({ dwellSeconds })
    .where(eq(devices.id, id))
    .returning({ id: devices.id });
  return updated.length > 0;
}

export async function renameDevice(
  db: Db,
  id: string,
  name: string,
): Promise<boolean> {
  const renamed = await db
    .update(devices)
    .set({ name })
    .where(eq(devices.id, id))
    .returning({ id: devices.id });
  return renamed.length > 0;
}

export async function requestForceFull(db: Db, id: string): Promise<boolean> {
  const requested = await db
    .update(devices)
    .set({ forceFull: true })
    .where(eq(devices.id, id))
    .returning({ id: devices.id });
  return requested.length > 0;
}

export async function clearForceFull(db: Db, id: string): Promise<void> {
  await db.update(devices).set({ forceFull: false }).where(eq(devices.id, id));
}

export async function removeDevice(db: Db, id: string): Promise<boolean> {
  const removed = await db
    .delete(devices)
    .where(eq(devices.id, id))
    .returning({ id: devices.id });
  return removed.length > 0;
}
