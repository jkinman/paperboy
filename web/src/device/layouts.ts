/**
 * A device's own ordered layout list (tickets #114 and #115).
 *
 * Each device owns its layouts and their dwells: adding a layout appends it to
 * the end with the five-minute default dwell, Show now makes an existing layout
 * current and restarts its dwell, reordering changes the list's order, a dwell
 * override changes how long a layout stays up, and removing a layout cleans up
 * the current state when needed — all without changing cycling or pinned.
 * Playback reads the same list from here; the Devices card writes it.
 */

import { and, asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import {
  deviceLayouts,
  devices,
  layouts,
  type DeviceRow,
} from '../db/schema';
import { DEFAULT_DWELL_SECONDS } from '../layouts';
import { findDeviceById } from './devices';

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
  const rows = await deviceLayoutRows(db)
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
  const rows = await deviceLayoutRows(db).orderBy(
    asc(deviceLayouts.position),
    asc(deviceLayouts.layoutId),
  );

  const byDevice = new Map<string, DeviceLayoutEntry[]>();
  for (const row of rows) {
    const entries = byDevice.get(row.deviceId) ?? [];
    entries.push(toDeviceLayoutEntry(row));
    byDevice.set(row.deviceId, entries);
  }
  return byDevice;
}

function deviceLayoutRows(db: Db) {
  return db
    .select({
      deviceId: deviceLayouts.deviceId,
      layoutId: deviceLayouts.layoutId,
      layoutName: layouts.name,
      position: deviceLayouts.position,
      dwellSeconds: deviceLayouts.dwellSeconds,
    })
    .from(deviceLayouts)
    .innerJoin(layouts, eq(layouts.id, deviceLayouts.layoutId));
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

/**
 * Removes one layout from a device's own list. Removing the layout the device
 * is currently showing (resolved at `now`, ignoring the quiet-hours overlay)
 * falls back to the first remaining layout and restarts its dwell; removing
 * any other layout leaves the current layout and dwell alone. If the removed
 * layout was the cycling anchor, the anchor is rebased onto the currently
 * resolved layout so its remaining dwell is preserved. Removing the last layout
 * leaves the device with no layouts (Hello). Mode is never changed.
 */
export async function removeDeviceLayout(
  db: Db,
  deviceId: string,
  layoutId: string,
  now: Date,
): Promise<boolean> {
  const [device, entries] = await Promise.all([
    findDeviceById(db, deviceId),
    listDeviceLayouts(db, deviceId),
  ]);
  if (device === null || !entries.some((entry) => entry.layoutId === layoutId)) {
    return false;
  }

  const anchorId = device.activeLayoutId ?? entries[0]?.layoutId ?? null;
  const position = resolveDeviceLayoutPosition(device, entries, now);
  const current = entries[position.index]?.layoutId ?? null;
  await db
    .delete(deviceLayouts)
    .where(
      and(
        eq(deviceLayouts.deviceId, deviceId),
        eq(deviceLayouts.layoutId, layoutId),
      ),
    );

  const remaining = entries.filter((entry) => entry.layoutId !== layoutId);
  await writeLayoutPositions(
    db,
    deviceId,
    remaining.map((entry) => entry.layoutId),
  );

  if (current === layoutId) {
    const first = remaining[0] ?? null;
    await db
      .update(devices)
      .set({
        activeLayoutId: first?.layoutId ?? null,
        dwellStartedAt: first === null ? null : now,
      })
      .where(eq(devices.id, deviceId));
  } else if (anchorId === layoutId && current !== null) {
    // The removed layout was only the cycling anchor (the device had moved on
    // to `current`): keep that layout and its remaining dwell rather than
    // leaving a dangling anchor that would restart from the list's first entry.
    await db
      .update(devices)
      .set({
        activeLayoutId: current,
        dwellStartedAt: new Date(now.getTime() - position.elapsedMs),
      })
      .where(eq(devices.id, deviceId));
  }
  return true;
}

/**
 * The index into `entries` the device is on at `now`: its stored anchor, or
 * where cycling has advanced to from that anchor and dwell start.
 */
export function resolveDeviceLayoutIndex(
  device: Pick<DeviceRow, 'activeLayoutId' | 'dwellStartedAt' | 'mode'>,
  entries: readonly DeviceLayoutEntry[],
  now: Date,
): number {
  return resolveDeviceLayoutPosition(device, entries, now).index;
}

interface DeviceLayoutPosition {
  readonly index: number;
  /** Milliseconds elapsed within the resolved layout's own dwell. */
  readonly elapsedMs: number;
}

function resolveDeviceLayoutPosition(
  device: Pick<DeviceRow, 'activeLayoutId' | 'dwellStartedAt' | 'mode'>,
  entries: readonly DeviceLayoutEntry[],
  now: Date,
): DeviceLayoutPosition {
  if (entries.length === 0) {
    return { index: 0, elapsedMs: 0 };
  }
  const found = entries.findIndex(
    (entry) => entry.layoutId === device.activeLayoutId,
  );
  const start = found === -1 ? 0 : found;

  if (device.mode === 'pinned') {
    return { index: start, elapsedMs: 0 };
  }

  const anchor = device.dwellStartedAt ?? now;
  let elapsedMs = now.getTime() - anchor.getTime();
  if (elapsedMs <= 0) {
    return { index: start, elapsedMs: 0 };
  }

  // Skip whole cycles first, so a device that has been away a long time lands in
  // one pass rather than one step per dwell.
  const cycleMs = entries.reduce(
    (sum, entry) => sum + entry.dwellSeconds * 1000,
    0,
  );
  if (cycleMs > 0) {
    elapsedMs -= Math.floor(elapsedMs / cycleMs) * cycleMs;
  }

  let index = start;
  let guard = 0;
  while (
    elapsedMs >= entries[index].dwellSeconds * 1000 &&
    guard < entries.length
  ) {
    if (entries[index].dwellSeconds <= 0) {
      break;
    }
    elapsedMs -= entries[index].dwellSeconds * 1000;
    index = (index + 1) % entries.length;
    guard += 1;
  }
  return { index, elapsedMs };
}

/**
 * Sets or clears one layout's dwell override in a device's own list. Null
 * restores the five-minute default. Returns false when the layout is not on
 * the device.
 */
export async function setDeviceLayoutDwell(
  db: Db,
  deviceId: string,
  layoutId: string,
  dwellSeconds: number | null,
): Promise<boolean> {
  const updated = await db
    .update(deviceLayouts)
    .set({ dwellSeconds })
    .where(
      and(
        eq(deviceLayouts.deviceId, deviceId),
        eq(deviceLayouts.layoutId, layoutId),
      ),
    )
    .returning({ layoutId: deviceLayouts.layoutId });
  return updated.length > 0;
}

/**
 * Moves one layout one place up or down in a device's own list. Returns false
 * at the ends of the list or when the layout is not on the device.
 */
export async function moveDeviceLayout(
  db: Db,
  deviceId: string,
  layoutId: string,
  direction: 'up' | 'down',
): Promise<boolean> {
  const entries = await listDeviceLayouts(db, deviceId);
  const order = entries.map((entry) => entry.layoutId);
  const index = order.indexOf(layoutId);
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index === -1 || target < 0 || target >= order.length) {
    return false;
  }
  [order[index], order[target]] = [order[target], order[index]];
  return reorderDeviceLayouts(db, deviceId, order);
}

/**
 * Sets a device's layouts to `orderedLayoutIds`, in that order. The order must
 * be exactly the device's current list (same ids, no duplicates), otherwise
 * nothing changes and it returns false.
 */
export async function reorderDeviceLayouts(
  db: Db,
  deviceId: string,
  orderedLayoutIds: readonly string[],
): Promise<boolean> {
  if ((await findDeviceById(db, deviceId)) === null) {
    return false;
  }

  const existing = await listDeviceLayouts(db, deviceId);
  if (existing.length !== orderedLayoutIds.length) {
    return false;
  }
  const existingIds = new Set(existing.map((entry) => entry.layoutId));
  if (
    new Set(orderedLayoutIds).size !== orderedLayoutIds.length ||
    orderedLayoutIds.some((layoutId) => !existingIds.has(layoutId))
  ) {
    return false;
  }

  await writeLayoutPositions(db, deviceId, orderedLayoutIds);
  return true;
}

async function writeLayoutPositions(
  db: Db,
  deviceId: string,
  orderedLayoutIds: readonly string[],
): Promise<void> {
  for (const [position, layoutId] of orderedLayoutIds.entries()) {
    await db
      .update(deviceLayouts)
      .set({ position })
      .where(
        and(
          eq(deviceLayouts.deviceId, deviceId),
          eq(deviceLayouts.layoutId, layoutId),
        ),
      );
  }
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
