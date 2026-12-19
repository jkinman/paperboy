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

export interface DeviceLayoutEntry {
  readonly layoutId: string;
  readonly layoutName: string;
  readonly position: number;
  readonly dwellSeconds: number;
  readonly dwellOverride: number | null;
}

export async function listDeviceLayouts(
  db: Db,
  deviceId: string,
): Promise<DeviceLayoutEntry[]> {
  const rows = await deviceLayoutRows(db)
    .where(eq(deviceLayouts.deviceId, deviceId))
    .orderBy(asc(deviceLayouts.position), asc(deviceLayouts.layoutId));
  return rows.map(toDeviceLayoutEntry);
}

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

export function resolveDeviceLayoutIndex(
  device: Pick<DeviceRow, 'activeLayoutId' | 'dwellStartedAt' | 'mode'>,
  entries: readonly DeviceLayoutEntry[],
  now: Date,
): number {
  return resolveDeviceLayoutPosition(device, entries, now).index;
}

interface DeviceLayoutPosition {
  readonly index: number;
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
