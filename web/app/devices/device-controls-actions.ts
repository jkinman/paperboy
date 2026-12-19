'use server';

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import type { DeviceMode } from '@/db/schema';
import { setDeviceBadge, setDeviceDwell } from '@/device/devices';
import { parseDwell } from '@/device/dwell';
import {
  addDeviceLayout,
  moveDeviceLayout,
  removeDeviceLayout,
} from '@/device/layouts';
import { setDeviceMode } from '@/device/playback';
import { DEFAULT_DWELL_SECONDS } from '@/layouts';

export async function setModeAction(
  deviceId: string,
  mode: DeviceMode,
): Promise<void> {
  const { db, clock } = await runtimeDeps();
  await setDeviceMode(db, deviceId, mode, clock.now());
  revalidatePath('/devices');
}

export async function setBadgeAction(
  deviceId: string,
  badge: boolean,
): Promise<void> {
  const { db } = await runtimeDeps();
  await setDeviceBadge(db, deviceId, badge);
  revalidatePath('/devices');
}

export async function addLayoutAction(formData: FormData): Promise<void> {
  await runLayoutAction(formData, addDeviceLayout);
}

export async function moveLayoutAction(
  deviceId: string,
  layoutId: string,
  direction: 'up' | 'down',
): Promise<void> {
  if (!hasLayoutIds(deviceId, layoutId)) {
    return;
  }
  const { db } = await runtimeDeps();
  await moveDeviceLayout(db, deviceId, layoutId, direction);
  revalidatePath('/devices');
}

export async function setDwellAction(
  deviceId: string,
  formData: FormData,
): Promise<void> {
  if (deviceId === '') {
    return;
  }
  const raw = String(formData.get('dwellSeconds') ?? '');
  const dwellSeconds = parseDwell(raw) ?? DEFAULT_DWELL_SECONDS;
  const { db } = await runtimeDeps();
  await setDeviceDwell(db, deviceId, dwellSeconds);
  revalidatePath('/devices');
}

export async function removeLayoutAction(
  deviceId: string,
  layoutId: string,
): Promise<void> {
  if (!hasLayoutIds(deviceId, layoutId)) {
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
  if (!hasLayoutIds(deviceId, layoutId)) {
    return;
  }
  const { db, clock } = await runtimeDeps();
  await apply(db, deviceId, layoutId, clock.now());
  revalidatePath('/devices');
}

function hasLayoutIds(deviceId: string, layoutId: string): boolean {
  return deviceId !== '' && layoutId !== '';
}
