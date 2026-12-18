/**
 * Reading and updating devices (web/SPEC.md → Schema → devices).
 *
 * This is the server's device store: a deep module behind a small interface. It
 * authenticates by token (hashing before it looks anything up — the token
 * itself never leaves this boundary), records what a poll and a status report
 * store, and carries the dashboard's device-management mutations (#14): rename,
 * the one-shot force-full request and removal.
 */

import { eq } from 'drizzle-orm';
import type { Status } from 'protocol';

import type { Db } from '../db/client';
import { devices, type DeviceRow } from '../db/schema';
import { hashToken } from './tokens';

/** A device row as the server sees it. */
export type DeviceRecord = DeviceRow;

/** The device holding this token, or null when no device matches. */
export async function findDeviceByToken(
  db: Db,
  token: string,
): Promise<DeviceRecord | null> {
  const rows = await db
    .select()
    .from(devices)
    .where(eq(devices.tokenHash, hashToken(token)))
    .limit(1);
  return rows[0] ?? null;
}

/** One device by id, or null when there is none. */
export async function findDeviceById(
  db: Db,
  id: string,
): Promise<DeviceRecord | null> {
  const rows = await db
    .select()
    .from(devices)
    .where(eq(devices.id, id))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Records that the device polled at `at`, and the `nextPollSeconds` the server
 * just told it to wait before polling again. The stored interval is what
 * offline marking counts three of (see `isDeviceOnline`), so a device that is
 * sleeping through quiet hours is not read as dead.
 */
export async function recordDevicePoll(
  db: Db,
  id: string,
  at: Date,
  nextPollSeconds: number,
): Promise<void> {
  await db
    .update(devices)
    .set({ lastSeenAt: at, nextPollSeconds })
    .where(eq(devices.id, id));
}

/**
 * Stores the last status report a device sent (protocol/SPEC.md → Status
 * body). This is what the Devices page shows: firmware, memory, RSSI, refresh
 * counts, battery and the device's recent log lines.
 */
export async function recordDeviceStatus(
  db: Db,
  id: string,
  status: Status,
  at: Date,
): Promise<void> {
  await db
    .update(devices)
    .set({ lastStatus: status, lastStatusAt: at })
    .where(eq(devices.id, id));
}

/**
 * Turns the cycling/pinned badge on or off for one device (#17). The next frame
 * it polls reflects the change: the badge is part of the frame's inputs, so its
 * `ETag` changes and the device gets a fresh full frame.
 */
export async function setDeviceBadge(
  db: Db,
  id: string,
  badge: boolean,
): Promise<void> {
  await db.update(devices).set({ badge }).where(eq(devices.id, id));
}

/**
 * Renames a device (web/SPEC.md → Device management → Rename). The name is the
 * only owner-visible label, so this is all "rename" means. Returns whether a
 * device with that id exists.
 */
export async function renameDevice(
  db: Db,
  id: string,
  name: string,
): Promise<boolean> {
  const renamed = await db
    .update(devices)
    .set({ name })
    .where(eq(devices.id, id))
    .returning({ id: devices.id });
  return renamed.length > 0;
}

/**
 * Asks for the device's next poll to be a full refresh (web/SPEC.md → Device
 * management → Force full refresh). The flag is a one-shot the frame handler
 * consumes: ghosting is cleared by a full `gray2` frame, not by the render
 * itself. Returns whether a device with that id exists.
 */
export async function requestForceFull(db: Db, id: string): Promise<boolean> {
  const requested = await db
    .update(devices)
    .set({ forceFull: true })
    .where(eq(devices.id, id))
    .returning({ id: devices.id });
  return requested.length > 0;
}

/** Clears a consumed force-full request, so the next poll plans normally. */
export async function clearForceFull(db: Db, id: string): Promise<void> {
  await db.update(devices).set({ forceFull: false }).where(eq(devices.id, id));
}

/**
 * Removes a device, revoking its token (web/SPEC.md → Device management).
 *
 * The token hash goes with the row, so the removed unit's next request is a
 * `401` and it falls back to pairing. Returns whether a device was removed.
 */
export async function removeDevice(db: Db, id: string): Promise<boolean> {
  const removed = await db
    .delete(devices)
    .where(eq(devices.id, id))
    .returning({ id: devices.id });
  return removed.length > 0;
}
