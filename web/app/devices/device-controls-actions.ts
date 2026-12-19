'use server';

/**
 * The Devices page's device controls (web/SPEC.md → Dashboard → Devices, →
 * Modules → Device state machine; tickets #17, #114 and #115).
 *
 * Thin server actions: they read the form's values, run the app's real
 * {@link setDeviceMode}, device layout list mutations or {@link setDeviceBadge}
 * against the database and clock, and revalidate the page. The device observes
 * the change on its next poll, because the mode, layouts, dwells and badge are
 * all part of the frame's inputs.
 */

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import type { DeviceMode } from '@/db/schema';
import { setDeviceBadge } from '@/device/devices';
import { parseDwell } from '@/device/dwell';
import {
  addDeviceLayout,
  moveDeviceLayout,
  removeDeviceLayout,
  setDeviceLayoutDwell,
  showDeviceLayout,
} from '@/device/layouts';
import { setDeviceMode } from '@/device/playback';

/** Switches a device between cycling and pinned. */
export async function setModeAction(
  deviceId: string,
  mode: DeviceMode,
): Promise<void> {
  const { db, clock } = await runtimeDeps();
  await setDeviceMode(db, deviceId, mode, clock.now());
  revalidatePath('/devices');
}

/** Turns a device's cycling/pinned badge on or off. */
export async function setBadgeAction(
  deviceId: string,
  badge: boolean,
): Promise<void> {
  const { db } = await runtimeDeps();
  await setDeviceBadge(db, deviceId, badge);
  revalidatePath('/devices');
}

/** Appends the chosen layout to the device's list with the default dwell. */
export async function addLayoutAction(formData: FormData): Promise<void> {
  await runLayoutAction(formData, addDeviceLayout);
}

/** Show now: makes the chosen device layout current and restarts its dwell. */
export async function showLayoutAction(formData: FormData): Promise<void> {
  await runLayoutAction(formData, showDeviceLayout);
}

/** Moves one layout one place up or down within a device's own list. */
export async function moveLayoutAction(
  deviceId: string,
  layoutId: string,
  direction: 'up' | 'down',
): Promise<void> {
  if (!hasDeviceLayout(deviceId, layoutId)) {
    return;
  }
  const { db } = await runtimeDeps();
  await moveDeviceLayout(db, deviceId, layoutId, direction);
  revalidatePath('/devices');
}

/** Sets or clears the dwell override on one layout in a device's list. */
export async function setLayoutDwellAction(
  deviceId: string,
  layoutId: string,
  formData: FormData,
): Promise<void> {
  if (!hasDeviceLayout(deviceId, layoutId)) {
    return;
  }
  const raw = String(formData.get('dwellSeconds') ?? '');
  const { db } = await runtimeDeps();
  await setDeviceLayoutDwell(db, deviceId, layoutId, parseDwell(raw));
  revalidatePath('/devices');
}

/** Removes one layout from a device's own list. */
export async function removeLayoutAction(
  deviceId: string,
  layoutId: string,
): Promise<void> {
  if (!hasDeviceLayout(deviceId, layoutId)) {
    return;
  }
  const { db, clock } = await runtimeDeps();
  await removeDeviceLayout(db, deviceId, layoutId, clock.now());
  revalidatePath('/devices');
}

async function runLayoutAction(
  formData: FormData,
  apply: (
    db: Awaited<ReturnType<typeof runtimeDeps>>['db'],
    deviceId: string,
    layoutId: string,
    now: Date,
  ) => Promise<boolean>,
): Promise<void> {
  const deviceId = String(formData.get('deviceId') ?? '');
  const layoutId = String(formData.get('layoutId') ?? '');
  if (!hasDeviceLayout(deviceId, layoutId)) {
    return;
  }
  const { db, clock } = await runtimeDeps();
  await apply(db, deviceId, layoutId, clock.now());
  revalidatePath('/devices');
}

function hasDeviceLayout(deviceId: string, layoutId: string): boolean {
  return deviceId !== '' && layoutId !== '';
}
