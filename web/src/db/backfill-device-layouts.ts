/**
 * One-time data migration for device-owned layouts (#114).
 *
 * Every existing device inherits the layouts and dwells of the rotation it
 * resolves to at migration time: the open schedule's rotation if a schedule is
 * open, otherwise the device's chosen rotation, otherwise the oldest rotation.
 * Order and dwell overrides are copied exactly. A device with no resolved
 * rotation starts with an empty list. Quiet hours overlay the night layout and
 * do not change which rotation a device resolves to.
 *
 * {@link migrateDb} runs this only when the `device_layouts` migration has just
 * created the table, so new devices added later always start empty.
 */

import { asc, eq } from 'drizzle-orm';

import { defaultRotationId } from '../layouts';
import { activeSchedule } from '../schedule';
import { readSettings } from '../settings/settings';
import type { Db } from './client';
import { deviceLayouts, devices, rotationLayouts } from './schema';

/** Copies each existing device's resolved rotation into its own layout list. */
export async function backfillDeviceLayouts(db: Db, now: Date): Promise<void> {
  const settings = await readSettings(db);
  const schedule = await activeSchedule(db, now, settings.timezone);
  const oldestRotationId = await defaultRotationId(db);

  const deviceRows = await db
    .select({ id: devices.id, rotationId: devices.rotationId })
    .from(devices);

  for (const device of deviceRows) {
    const rotationId =
      schedule?.rotationId ?? device.rotationId ?? oldestRotationId;
    if (rotationId === null) {
      continue;
    }
    const entries = await db
      .select({
        layoutId: rotationLayouts.layoutId,
        position: rotationLayouts.position,
        dwellSeconds: rotationLayouts.dwellSeconds,
      })
      .from(rotationLayouts)
      .where(eq(rotationLayouts.rotationId, rotationId))
      .orderBy(asc(rotationLayouts.position), asc(rotationLayouts.layoutId));
    if (entries.length === 0) {
      continue;
    }
    await db.insert(deviceLayouts).values(
      entries.map((entry) => ({
        deviceId: device.id,
        layoutId: entry.layoutId,
        position: entry.position,
        dwellSeconds: entry.dwellSeconds,
      })),
    );
  }
}
