'use server';

/**
 * The Devices page's device controls (web/SPEC.md → Dashboard → Devices, →
 * Modules → Device state machine; ticket #17).
 *
 * Thin server actions: they read the form's values, run the app's real
 * {@link setDeviceMode}, {@link setDeviceLayout} or {@link setDeviceBadge}
 * against the database and clock, and revalidate the page. The device observes
 * the change on its next poll, because the mode, layout and badge are all part
 * of the frame's inputs.
 */

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import type { DeviceMode } from '@/db/schema';
import { setDeviceBadge } from '@/device/devices';
import { setDeviceLayout, setDeviceMode } from '@/device/rotation';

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

/** Puts a device on the chosen layout (`layoutId` empty selects the first). */
export async function setLayoutAction(formData: FormData): Promise<void> {
  const deviceId = String(formData.get('deviceId') ?? '');
  const layoutId = String(formData.get('layoutId') ?? '');
  if (deviceId === '' || layoutId === '') {
    return;
  }
  const { db, clock } = await runtimeDeps();
  await setDeviceLayout(db, deviceId, layoutId, clock.now());
  revalidatePath('/devices');
}
