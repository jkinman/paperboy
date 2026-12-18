/**
 * The device state machine (web/SPEC.md → Modules → Device state machine).
 *
 * Per device it holds the active rotation, which layout is on screen and the
 * cycling/pinned state. `resolve` answers the one question a poll asks — which
 * layout should this device draw now — and the setters are how the dashboard and
 * a button press (ticket #17) change that state. It reads time from an injected
 * `now`, so dwell timing is deterministic under test.
 *
 * Cycling is a pure function of the rotation, the anchor layout and the dwell
 * anchor: after `dwell` seconds the position advances one layout, per layout
 * override, wrapping at the end. Nothing is written on a poll; only a mode or
 * layout change writes, so polls never drift the timer.
 */

import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { devices, type DeviceMode, type DeviceRow } from '../db/schema';
import {
  defaultRotationId,
  getLayout,
  getRotationEntries,
  toRenderLayout,
  type RotationEntry,
} from '../layouts';
import { helloLayout, type Layout } from '../rendering';
import { findDeviceById } from './devices';

/** A device row as the state machine reads it. */
export type DeviceRecord = DeviceRow;

/** Which layout a device should draw, and the state it is in. */
export interface ResolvedDeviceLayout {
  /** The render layout, ready for the frame service. */
  readonly layout: Layout;
  /** The stored layout's id, or null when the device falls back to hello. */
  readonly layoutId: string | null;
  readonly mode: DeviceMode;
  /** The rotation the device is on, or null when it falls back to hello. */
  readonly rotationId: string | null;
}

/** Every device mode, for the dashboard's toggle (ticket #17). */
export const DEVICE_MODES: readonly DeviceMode[] = ['cycling', 'pinned'];

/**
 * The layout a device should draw at `now`: the first layout of its rotation
 * (pinned, for a new device), or its position in the rotation's timed cycle.
 */
export async function resolveDeviceLayout(
  db: Db,
  device: DeviceRecord,
  now: Date,
): Promise<ResolvedDeviceLayout> {
  const rotationId = device.rotationId ?? (await defaultRotationId(db));
  if (rotationId === null) {
    return fallback(device, null);
  }

  const entries = await getRotationEntries(db, rotationId);
  if (entries.length === 0) {
    return fallback(device, rotationId);
  }

  const entry = entries[resolveIndex(device, entries, now)];
  const stored = await getLayout(db, entry.layoutId);
  if (stored === null) {
    return fallback(device, rotationId);
  }
  return {
    layout: toRenderLayout(stored),
    layoutId: stored.id,
    mode: device.mode,
    rotationId,
  };
}

/**
 * Switches a device between cycling and pinned. Pinning freezes the layout it is
 * showing; starting to cycle begins a fresh dwell on that same layout.
 */
export async function setDeviceMode(
  db: Db,
  deviceId: string,
  mode: DeviceMode,
  now: Date,
): Promise<void> {
  if (mode === 'pinned') {
    const device = await findDeviceById(db, deviceId);
    if (device === null) {
      return;
    }
    const shown = await resolveDeviceLayout(db, device, now);
    await db
      .update(devices)
      .set({ mode, activeLayoutId: shown.layoutId, dwellStartedAt: now })
      .where(eq(devices.id, deviceId));
    return;
  }
  await db
    .update(devices)
    .set({ mode, dwellStartedAt: now })
    .where(eq(devices.id, deviceId));
}

/**
 * Puts a device on a specific layout and restarts its dwell. This is the
 * dashboard's "switch layout" and, with {@link nextLayoutId}, the `next` button.
 */
export async function setDeviceLayout(
  db: Db,
  deviceId: string,
  layoutId: string,
  now: Date,
): Promise<void> {
  await db
    .update(devices)
    .set({ activeLayoutId: layoutId, dwellStartedAt: now })
    .where(eq(devices.id, deviceId));
}

/**
 * Points a device at a rotation (or the default one, with null), starting on its
 * first layout.
 */
export async function setDeviceRotation(
  db: Db,
  deviceId: string,
  rotationId: string | null,
  now: Date,
): Promise<void> {
  await db
    .update(devices)
    .set({ rotationId, activeLayoutId: null, dwellStartedAt: now })
    .where(eq(devices.id, deviceId));
}

/** The layout after `currentId` in a rotation, wrapping at the end. */
export function nextLayoutId(
  entries: readonly RotationEntry[],
  currentId: string | null,
): string | null {
  if (entries.length === 0) {
    return null;
  }
  const index = entries.findIndex((entry) => entry.layoutId === currentId);
  return entries[(index === -1 ? 0 : index + 1) % entries.length].layoutId;
}

/**
 * Moves a device to the next layout in its rotation — the `next` button
 * (protocol/SPEC.md → Buttons) — wrapping at the end. The move restarts the
 * device's dwell from `now`, so while cycling the chosen layout gets its full
 * dwell; it returns the layout it moved to, or null when the device has no
 * rotation to advance through.
 */
export async function pressNextLayout(
  db: Db,
  device: DeviceRecord,
  now: Date,
): Promise<string | null> {
  const resolved = await resolveDeviceLayout(db, device, now);
  if (resolved.rotationId === null) {
    return null;
  }
  const entries = await getRotationEntries(db, resolved.rotationId);
  const layoutId = nextLayoutId(entries, resolved.layoutId);
  if (layoutId === null) {
    return null;
  }
  await setDeviceLayout(db, device.id, layoutId, now);
  return layoutId;
}

/** The `mode` button: flips a device between cycling and pinned (ticket #17). */
export async function toggleDeviceMode(
  db: Db,
  device: DeviceRecord,
  now: Date,
): Promise<DeviceMode> {
  const mode: DeviceMode = device.mode === 'cycling' ? 'pinned' : 'cycling';
  await setDeviceMode(db, device.id, mode, now);
  return mode;
}

/** The index into `entries` the device is on at `now`. */
function resolveIndex(
  device: DeviceRecord,
  entries: readonly RotationEntry[],
  now: Date,
): number {
  const found = entries.findIndex(
    (entry) => entry.layoutId === device.activeLayoutId,
  );
  const start = found === -1 ? 0 : found;

  if (device.mode === 'pinned') {
    return start;
  }

  const anchor = device.dwellStartedAt ?? now;
  let elapsedMs = now.getTime() - anchor.getTime();
  if (elapsedMs <= 0) {
    return start;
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
  return index;
}

/** The hello layout, for a device with no rotation or no layouts in it. */
function fallback(
  device: DeviceRecord,
  rotationId: string | null,
): ResolvedDeviceLayout {
  return {
    layout: helloLayout,
    layoutId: null,
    mode: device.mode,
    rotationId,
  };
}
