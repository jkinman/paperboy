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
 * override, wrapping at the end. A poll only writes when a schedule has just
 * switched rotations (see {@link resolveDeviceLayout}); within a window it is
 * pure, so polls never drift the timer.
 *
 * Schedules and quiet hours (#22) sit on top: `resolve` reads the owner's
 * timezone and the weekly rules, so the rotation a device shows follows the
 * time of day, and quiet hours overlay the night layout without touching the
 * device's stored rotation, layout or mode — which is what lets the previous
 * state resume when they end.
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
import { activeQuietHours, activeSchedule } from '../schedule';
import { readSettings } from '../settings/settings';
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

/** Options for {@link resolveDeviceLayout}. */
export interface ResolveLayoutOptions {
  /**
   * Skip the quiet-hours overlay and resolve the device's rotation layout, as
   * pinning needs (it freezes what the rotation shows, not the night layout).
   */
  readonly ignoreQuietHours?: boolean;
}

/**
 * The layout a device should draw at `now`: the night layout while quiet hours
 * are open, otherwise the first layout of the schedule-selected rotation (pinned,
 * for a new device) or its position in the rotation's timed cycle.
 *
 * A schedule that switches rotations starts the device on the new rotation's
 * first layout and restarts its dwell. This is the one write a poll makes: the
 * device's anchor belongs to the rotation it was on, so when it is not in the
 * scheduled one the reset is stored once and later polls stay pure.
 */
export async function resolveDeviceLayout(
  db: Db,
  device: DeviceRecord,
  now: Date,
  options: ResolveLayoutOptions = {},
): Promise<ResolvedDeviceLayout> {
  const settings = await readSettings(db);
  const timeZone = settings.timezone;

  // Quiet hours overlay the night layout and do not touch stored state, so the
  // device's rotation, layout and mode are all still there when they end.
  if (options.ignoreQuietHours !== true) {
    const quiet = await activeQuietHours(db, now, timeZone);
    if (quiet !== null) {
      const night = await getLayout(db, quiet.rule.layoutId);
      if (night !== null) {
        return {
          layout: toRenderLayout(night),
          layoutId: night.id,
          mode: device.mode,
          rotationId: device.rotationId,
        };
      }
    }
  }

  const schedule = await activeSchedule(db, now, timeZone);
  const rotationId =
    schedule?.rotationId ?? device.rotationId ?? (await defaultRotationId(db));
  if (rotationId === null) {
    return fallback(device, null);
  }

  const entries = await getRotationEntries(db, rotationId);
  if (entries.length === 0) {
    return fallback(device, rotationId);
  }

  // A schedule switch starts on the new rotation's first layout. The device's
  // anchor belongs to the rotation it was on, so when it is not in this one,
  // reset to the first layout and restart its dwell (stored, so cycling
  // advances from the switch and later polls stay pure).
  let anchored = device;
  if (
    schedule !== null &&
    !entries.some((entry) => entry.layoutId === device.activeLayoutId)
  ) {
    const first = entries[0]!;
    anchored = { ...device, activeLayoutId: first.layoutId, dwellStartedAt: now };
    await db
      .update(devices)
      .set({ activeLayoutId: first.layoutId, dwellStartedAt: now })
      .where(eq(devices.id, device.id));
  }

  const entry = entries[resolveIndex(anchored, entries, now)];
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
    // Freeze the rotation's current layout, not the quiet-hours night layout:
    // quiet hours overlay without changing what the device is anchored on.
    const shown = await resolveDeviceLayout(db, device, now, {
      ignoreQuietHours: true,
    });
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
  // Advance from the rotation's own layout, not the quiet-hours night layout:
  // quiet hours overlay without changing what the device is anchored on, so the
  // night layout is not in the rotation and would send `next` back to the first
  // entry instead of the one after (story 22).
  const resolved = await resolveDeviceLayout(db, device, now, {
    ignoreQuietHours: true,
  });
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
