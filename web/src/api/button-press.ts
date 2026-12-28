import { buttonRequestSchema, type ButtonKey } from 'protocol';

import type { Db } from '../db/client';
import type { DeviceRecord } from '../device/devices';
import { findDeviceById } from '../device/devices';
import { pressNextLayout, toggleDeviceMode } from '../device/playback';
import { readJson } from './responses';

export async function readButtonKey(request: Request): Promise<ButtonKey | null> {
  const parsed = buttonRequestSchema.safeParse(await readJson(request));
  return parsed.success ? parsed.data.key : null;
}

export async function applyButtonPress(
  db: Db,
  device: DeviceRecord,
  key: ButtonKey,
  now: Date,
): Promise<DeviceRecord> {
  if (key === 'next') {
    await pressNextLayout(db, device, now);
  } else {
    await toggleDeviceMode(db, device, now);
  }
  return (await findDeviceById(db, device.id)) ?? device;
}
