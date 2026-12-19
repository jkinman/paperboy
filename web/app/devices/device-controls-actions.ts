'use server';

/**
 * The Devices page's device controls (web/SPEC.md → Dashboard → Devices, →
 * Modules → Device state machine; tickets #17 and #114).
 *
 * Thin server actions: they read the form's values, run the app's real
 * {@link setDeviceMode}, {@link addDeviceLayout}, {@link showDeviceLayout} or
 * {@link setDeviceBadge} against the database and clock, and revalidate the
 * page. The device observes the change on its next poll, because the mode,
 * layouts and badge are all part of the frame's inputs.
 */

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import type { DeviceMode } from '@/db/schema';
import { setDeviceBadge } from '@/device/devices';
import { addDeviceLayout, showDeviceLayout } from '@/device/layouts';
import { setDeviceMode } from '@/device/rotation';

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
  if (deviceId === '' || layoutId === '') {
    return;
  }
  const { db, clock } = await runtimeDeps();
  await apply(db, deviceId, layoutId, clock.now());
  revalidatePath('/devices');
}
