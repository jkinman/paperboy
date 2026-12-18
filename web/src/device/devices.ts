/**
 * Reading and updating devices (web/SPEC.md → Schema → devices).
 *
 * This is the server's device store: a deep module behind a small interface.
 * Authentication is by token, which the store hashes before it looks anything
 * up; the token itself never leaves this boundary.
 */

import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { devices, type DeviceRow } from '../db/schema';
import { hashToken } from './tokens';

/** A device row as the server sees it. */
export type DeviceRecord = DeviceRow;

/** The device holding this token, or null when no device matches. */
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

/** Records that the device polled at `at` (updated on every successful poll). */
export async function recordDeviceSeen(
  db: Db,
  id: string,
  at: Date,
): Promise<void> {
  await db.update(devices).set({ lastSeenAt: at }).where(eq(devices.id, id));
}
