import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { hashToken } from '../device/tokens';
import type { Db } from './client';
import { devices, type DeviceRow } from './schema';

export const DEV_DEVICE_ID = 'dev';

export interface DeviceSeed {
  readonly token: string;
  readonly now: Date;
  readonly id?: string;
  readonly name?: string;
  readonly hwId?: string | null;
}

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
