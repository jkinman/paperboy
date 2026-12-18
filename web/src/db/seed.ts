/**
 * Seeding devices (web/SPEC.md → Other decisions).
 *
 * A small, explicit way to put devices in a database: the API test harness
 * seeds one so tests have a device with a known token, and later tickets (the
 * emulator, demo data) can seed more. In production devices arrive through
 * pairing (#5), so the app itself never seeds one. Seeding is idempotent, so
 * restarting doesn't fail on the unique token hash.
 */

import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { hashToken } from '../device/tokens';
import type { Db } from './client';
import { devices, type DeviceRow } from './schema';

/** The id of the seeded development device. */
export const DEV_DEVICE_ID = 'dev';

export interface DeviceSeed {
  readonly token: string;
  readonly now: Date;
  readonly id?: string;
  readonly name?: string;
  readonly hwId?: string | null;
}

/**
 * Inserts a device holding `token`, or returns the existing device when that
 * token is already seeded. The token itself is only ever hashed.
 */
export async function seedDevice(db: Db, seed: DeviceSeed): Promise<DeviceRow> {
  const row = {
    id: seed.id ?? `device_${randomUUID()}`,
    name: seed.name ?? 'Device',
    hwId: seed.hwId ?? null,
    tokenHash: hashToken(seed.token),
    createdAt: seed.now,
    lastSeenAt: null,
  };

  const inserted = await db.insert(devices).values(row).returning();
  if (inserted[0] !== undefined) {
    return inserted[0];
  }

  const existing = await db
    .select()
    .from(devices)
    .where(eq(devices.tokenHash, row.tokenHash))
    .limit(1);
  return existing[0]!;
}

/** Seeds the development device this app exposes locally, idempotently. */
export async function seedDevDevice(
  db: Db,
  token: string,
  now: Date,
): Promise<DeviceRow> {
  const existing = await db
    .select()
    .from(devices)
    .where(eq(devices.id, DEV_DEVICE_ID))
    .limit(1);
  const row = existing[0];
  if (row !== undefined) {
    const tokenHash = hashToken(token);
    if (row.tokenHash === tokenHash) {
      return row;
    }
    const updated = await db
      .update(devices)
      .set({ tokenHash })
      .where(eq(devices.id, DEV_DEVICE_ID))
      .returning();
    return updated[0] ?? row;
  }
  return seedDevice(db, {
    id: DEV_DEVICE_ID,
    name: 'Development device',
    hwId: 'dev',
    token,
    now,
  });
}
