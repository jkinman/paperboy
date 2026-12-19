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

import { eq } from 'drizzle-orm';

import { defaultRotationId, getRotationEntries } from '../layouts';
import { activeSchedule } from '../schedule';
import { readSettings } from '../settings/settings';
import type { Db } from './client';
import { deviceLayouts, devices } from './schema';

/** Copies each existing device's resolved rotation into its own layout list. */
export async function backfillDeviceLayouts(db: Db, now: Date): Promise<void> {
  const settings = await readSettings(db);
  const schedule = await activeSchedule(db, now, settings.timezone);
  const oldestRotationId = await defaultRotationId(db);

  const deviceRows = await db
    .select({
      id: devices.id,
      rotationId: devices.rotationId,
      activeLayoutId: devices.activeLayoutId,
    })
    .from(devices);

  for (const device of deviceRows) {
    const rotationId =
      schedule?.rotationId ?? device.rotationId ?? oldestRotationId;
    const entries =
      rotationId === null ? [] : await getRotationEntries(db, rotationId);
    const layoutIds = new Set(entries.map((entry) => entry.layoutId));

    if (entries.length === 0) {
      // A device inheriting no layout has no anchor either, so it resolves to
      // Hello and starts clean if the owner later adds a layout.
      if (device.activeLayoutId !== null) {
        await db
          .update(devices)
          .set({ activeLayoutId: null, dwellStartedAt: null })
          .where(eq(devices.id, device.id));
      }
      continue;
    }

    await db.insert(deviceLayouts).values(
      entries.map((entry) => ({
        deviceId: device.id,
        layoutId: entry.layoutId,
        position: entry.position,
        dwellSeconds: entry.dwellOverride,
      })),
    );

    // The old anchor may belong to a rotation this device no longer resolves
    // to. Start it on the inherited list's first layout with a fresh dwell, as
    // a schedule switch did before migration.
    if (
      device.activeLayoutId === null ||
      !layoutIds.has(device.activeLayoutId)
    ) {
      await db
        .update(devices)
        .set({ activeLayoutId: entries[0].layoutId, dwellStartedAt: now })
        .where(eq(devices.id, device.id));
    }
  }
}
