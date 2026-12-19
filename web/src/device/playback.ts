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
  resolveDeviceLayoutIndex,
  showDeviceLayout,
  type DeviceLayoutEntry,
} from './layouts';

export type DeviceRecord = DeviceRow;

export interface ResolvedDeviceLayout {
  readonly layout: Layout;
  readonly layoutId: string | null;
  readonly mode: DeviceMode;
}

export const DEVICE_MODES: readonly DeviceMode[] = ['cycling', 'pinned'];

export interface ResolveLayoutOptions {
  readonly ignoreQuietHours?: boolean;
}

export async function resolveDeviceLayout(
  db: Db,
  device: DeviceRecord,
  now: Date,
  options: ResolveLayoutOptions = {},
): Promise<ResolvedDeviceLayout> {
  const settings = await readSettings(db);
  const timeZone = settings.timezone;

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

  const entry = entries[resolveDeviceLayoutIndex(device, entries, now)];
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

export async function pressNextLayout(
  db: Db,
  device: DeviceRecord,
  now: Date,
): Promise<string | null> {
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

export async function toggleDeviceMode(
  db: Db,
  device: DeviceRecord,
  now: Date,
): Promise<DeviceMode> {
  const mode: DeviceMode = device.mode === 'cycling' ? 'pinned' : 'cycling';
  await setDeviceMode(db, device.id, mode, now);
  return mode;
}

function fallback(device: DeviceRecord): ResolvedDeviceLayout {
  return {
    layout: helloLayout,
    layoutId: null,
    mode: device.mode,
  };
}
