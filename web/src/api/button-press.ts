/**
 * The button press shared by `POST /api/v1/button` and `POST /api/v1/view/button`
 * (protocol/SPEC.md → Buttons; ADR 0013).
 *
 * A device and a view press the same two server-side keys with the same body,
 * `{"key":"next"}` or `{"key":"mode"}`, and both then re-read the Device so the
 * frame they render reflects the press. This module holds that parsing and the
 * press itself; the endpoints stay their own thin handlers, with their own
 * authentication and side effects (a device press is also a poll).
 */

import { buttonRequestSchema, type ButtonKey } from 'protocol';

import type { Db } from '../db/client';
import type { DeviceRecord } from '../device/devices';
import { findDeviceById } from '../device/devices';
import { pressNextLayout, toggleDeviceMode } from '../device/playback';
import { readJson } from './responses';

/**
 * Reads a button request body and returns the key it names, or null when the
 * body is not JSON or names no server-side key.
 */
export async function readButtonKey(request: Request): Promise<ButtonKey | null> {
  const parsed = buttonRequestSchema.safeParse(await readJson(request));
  return parsed.success ? parsed.data.key : null;
}

/**
 * Applies a parsed button key to `device` and returns the re-read Device, since
 * the press changed its layout or mode and the frame's inputs come from that
 * row. The device's own frame and poll state are left to the caller.
 */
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
