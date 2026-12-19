/**
 * A device's own ordered layout list (web/SPEC.md → Layout; ticket #114).
 *
 * Each device owns its layouts and their dwells: adding a layout appends it to
 * the end with the five-minute default dwell, and Show now makes an existing
 * layout current and restarts its dwell without changing cycling or pinned.
 * Playback reads the same list from here; the Devices card writes it.
 */

import { and, asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { deviceLayouts, devices, layouts } from '../db/schema';
import { DEFAULT_DWELL_SECONDS } from '../layouts';

/** One layout's place in a device's ordered list, with the dwell it gets. */
export interface DeviceLayoutEntry {
  readonly layoutId: string;
  readonly layoutName: string;
  readonly position: number;
  /** The override when set, otherwise {@link DEFAULT_DWELL_SECONDS}. */
  readonly dwellSeconds: number;
  /** The per-layout override; null when it uses the default. */
  readonly dwellOverride: number | null;
}

/** A device's layouts, in order. Empty when the device has none. */
export async function listDeviceLayouts(
  db: Db,
  deviceId: string,
): Promise<DeviceLayoutEntry[]> {
  const rows = await db
    .select({
      layoutId: deviceLayouts.layoutId,
      layoutName: layouts.name,
      position: deviceLayouts.position,
      dwellSeconds: deviceLayouts.dwellSeconds,
    })
    .from(deviceLayouts)
    .innerJoin(layouts, eq(layouts.id, deviceLayouts.layoutId))
    .where(eq(deviceLayouts.deviceId, deviceId))
    .orderBy(asc(deviceLayouts.position), asc(deviceLayouts.layoutId));
  return rows.map(toDeviceLayoutEntry);
}

/**
 * Every device's layouts in one query, keyed by device id. Devices with none
 * are absent from the map; callers default them to an empty list.
 */
export async function listAllDeviceLayouts(
  db: Db,
): Promise<Map<string, DeviceLayoutEntry[]>> {
  const rows = await db
    .select({
      deviceId: deviceLayouts.deviceId,
      layoutId: deviceLayouts.layoutId,
      layoutName: layouts.name,
      position: deviceLayouts.position,
      dwellSeconds: deviceLayouts.dwellSeconds,
    })
    .from(deviceLayouts)
    .innerJoin(layouts, eq(layouts.id, deviceLayouts.layoutId))
    .orderBy(asc(deviceLayouts.position), asc(deviceLayouts.layoutId));

  const byDevice = new Map<string, DeviceLayoutEntry[]>();
  for (const row of rows) {
    const entries = byDevice.get(row.deviceId) ?? [];
    entries.push(toDeviceLayoutEntry(row));
    byDevice.set(row.deviceId, entries);
  }
  return byDevice;
}

/**
 * Appends `layoutId` to the end of a device's list with the default dwell (or
 * an explicit dwell, for tests and future editing). The first layout added to
 * an empty device also becomes its current layout, so it leaves Hello at once.
 * Returns whether the layout was added; a missing device/layout or a layout
 * already on the device is refused.
 */
export async function addDeviceLayout(
  db: Db,
  deviceId: string,
  layoutId: string,
  now: Date,
  dwellSeconds: number | null = null,
): Promise<boolean> {
  const deviceRows = await db
    .select({ id: devices.id })
    .from(devices)
    .where(eq(devices.id, deviceId))
    .limit(1);
  if (deviceRows.length === 0) {
    return false;
  }
  const layoutRows = await db
    .select({ id: layouts.id })
    .from(layouts)
    .where(eq(layouts.id, layoutId))
    .limit(1);
  if (layoutRows.length === 0) {
    return false;
  }

  const existing = await listDeviceLayouts(db, deviceId);
  if (existing.some((entry) => entry.layoutId === layoutId)) {
    return false;
  }
  const position =
    existing.length === 0
      ? 0
      : Math.max(...existing.map((entry) => entry.position)) + 1;

  await db.insert(deviceLayouts).values({
    deviceId,
    layoutId,
    position,
    dwellSeconds,
  });
  if (existing.length === 0) {
    await db
      .update(devices)
      .set({ activeLayoutId: layoutId, dwellStartedAt: now })
      .where(eq(devices.id, deviceId));
  }
  return true;
}

/**
 * Show now: makes a layout already on the device current and restarts its
 * dwell. The device's cycling/pinned mode is left alone. Returns false when the
 * device or its layout entry is missing.
 */
export async function showDeviceLayout(
  db: Db,
  deviceId: string,
  layoutId: string,
  now: Date,
): Promise<boolean> {
  const entries = await db
    .select({ layoutId: deviceLayouts.layoutId })
    .from(deviceLayouts)
    .where(
      and(
        eq(deviceLayouts.deviceId, deviceId),
        eq(deviceLayouts.layoutId, layoutId),
      ),
    )
    .limit(1);
  if (entries.length === 0) {
    return false;
  }
  const updated = await db
    .update(devices)
    .set({ activeLayoutId: layoutId, dwellStartedAt: now })
    .where(eq(devices.id, deviceId))
    .returning({ id: devices.id });
  return updated.length > 0;
}

function toDeviceLayoutEntry(row: {
  layoutId: string;
  layoutName: string;
  position: number;
  dwellSeconds: number | null;
}): DeviceLayoutEntry {
  return {
    layoutId: row.layoutId,
    layoutName: row.layoutName,
    position: row.position,
    dwellSeconds: row.dwellSeconds ?? DEFAULT_DWELL_SECONDS,
    dwellOverride: row.dwellSeconds,
  };
}
