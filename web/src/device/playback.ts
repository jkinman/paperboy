/**
 * The device playback module (web/SPEC.md → Modules → Device state machine).
 *
 * Per device it holds which layout is on screen, the device's own ordered
 * layout list and the cycling/pinned state. `resolve` answers the one question a
 * poll asks — which layout should this device draw now — and the setters are
 * how the dashboard and a button press change that state. It reads time from an
 * injected `now`, so dwell timing is deterministic under test.
 *
 * Cycling is a pure function of the device's layouts, the anchor layout and the
 * dwell anchor: after its dwell seconds the position advances one layout, per
 * layout override, wrapping at the end. Polls never drift the timer. Pinned
 * stays on the current layout. A new device with no layouts renders Hello.
 *
 * Quiet hours sit on top: `resolve` reads the owner's timezone and the nightly
 * windows, and overlays the night layout without touching the device's stored
 * layouts, current layout or mode — which is what lets the previous state
 * resume when quiet hours end.
 */

import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { devices, type DeviceMode, type DeviceRow } from '../db/schema';
import { getLayout, toRenderLayout } from '../layouts';
import { helloLayout, type Layout } from '../rendering';
import { activeQuietHours } from '../quiet-hours';
import { readSettings } from '../settings/settings';
import { findDeviceById } from './devices';
import {
  listDeviceLayouts,
  showDeviceLayout,
  type DeviceLayoutEntry,
} from './layouts';

/** A device row as the state machine reads it. */
export type DeviceRecord = DeviceRow;

/** Which layout a device should draw, and the state it is in. */
export interface ResolvedDeviceLayout {
  /** The render layout, ready for the frame service. */
  readonly layout: Layout;
  /** The stored layout's id, or null when the device falls back to hello. */
  readonly layoutId: string | null;
  readonly mode: DeviceMode;
}

/** Every device mode, for the dashboard's toggle (ticket #17). */
export const DEVICE_MODES: readonly DeviceMode[] = ['cycling', 'pinned'];

/** Options for {@link resolveDeviceLayout}. */
export interface ResolveLayoutOptions {
  /**
   * Skip the quiet-hours overlay and resolve the device's own layout, as
   * pinning and `next` need (they work on what the device shows, not the night
   * layout).
   */
  readonly ignoreQuietHours?: boolean;
}

/**
 * The layout a device should draw at `now`: the night layout while quiet hours
 * are open, otherwise the current layout of the device's own ordered list —
 * the pinned anchor, or its position in the timed cycle. A device with no
 * layouts falls back to the built-in Hello layout.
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
  // device's layouts, current layout and mode are all still there when they end.
  if (options.ignoreQuietHours !== true) {
    const quiet = await activeQuietHours(db, now, timeZone);
    if (quiet !== null) {
      const night = await getLayout(db, quiet.window.layoutId);
      if (night !== null) {
        return {
          layout: toRenderLayout(night),
          layoutId: night.id,
          mode: device.mode,
        };
      }
    }
  }

  const entries = await listDeviceLayouts(db, device.id);
  if (entries.length === 0) {
    return fallback(device);
  }

  const entry = entries[resolveIndex(device, entries, now)];
  const stored = await getLayout(db, entry.layoutId);
  if (stored === null) {
    return fallback(device);
  }
  return {
    layout: toRenderLayout(stored),
    layoutId: stored.id,
    mode: device.mode,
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
    // Freeze the device's current layout, not the quiet-hours night layout:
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

/** The layout after `currentId` in a device's ordered list, wrapping at the end. */
export function nextLayoutId(
  entries: readonly DeviceLayoutEntry[],
  currentId: string | null,
): string | null {
  if (entries.length === 0) {
    return null;
  }
  const index = entries.findIndex((entry) => entry.layoutId === currentId);
  return entries[(index === -1 ? 0 : index + 1) % entries.length].layoutId;
}

/**
 * Moves a device to the next layout in its own list — the `next` button
 * (protocol/SPEC.md → Buttons) — wrapping at the end. The move restarts the
 * device's dwell from `now`, so while cycling the chosen layout gets its full
 * dwell; it returns the layout it moved to, or null when the device has no
 * layouts to advance through.
 */
export async function pressNextLayout(
  db: Db,
  device: DeviceRecord,
  now: Date,
): Promise<string | null> {
  // Advance from the device's own layout, not the quiet-hours night layout:
  // quiet hours overlay without changing what the device is anchored on, so the
  // night layout is not in the device's list and would send `next` back to the
  // first entry instead of the one after.
  const resolved = await resolveDeviceLayout(db, device, now, {
    ignoreQuietHours: true,
  });
  const entries = await listDeviceLayouts(db, device.id);
  const layoutId = nextLayoutId(entries, resolved.layoutId);
  if (layoutId === null) {
    return null;
  }
  await showDeviceLayout(db, device.id, layoutId, now);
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
  entries: readonly DeviceLayoutEntry[],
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

/** The hello layout, for a device with no layouts. */
function fallback(device: DeviceRecord): ResolvedDeviceLayout {
  return {
    layout: helloLayout,
    layoutId: null,
    mode: device.mode,
  };
}
