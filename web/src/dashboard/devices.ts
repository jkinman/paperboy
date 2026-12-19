import { desc, eq } from 'drizzle-orm';
import { isPairingCode, PANEL_ID, type Status } from 'protocol';

import type { Db } from '../db/client';
import { devices, frames, type DeviceMode, type DeviceViewLinkRow } from '../db/schema';
import {
  deviceKind,
  EMULATOR_FW_PREFIX,
  isEmulatorHwId,
  type DeviceKind,
} from '../device/kind';
import {
  authorizeEmulatorOpen,
  claimPairingCode,
} from '../device/pairing';
import {
  findDeviceById,
  renameDevice as renameDeviceRow,
  requestForceFull,
} from '../device/devices';
import {
  listAllDeviceLayouts,
  type DeviceLayoutEntry,
} from '../device/layouts';
import { listAllViewLinks, mintViewLink } from '../device/view-links';
import { emulatorPath } from '../emulator/registry';

export { deviceKind, type DeviceKind };

export const MAX_DEVICE_NAME_LENGTH = 60;

export const OFFLINE_AFTER_MISSED_POLLS = 3;

export function isDeviceOnline(
  lastSeenAt: Date | null,
  nextPollSeconds: number,
  now: Date,
): boolean {
  if (lastSeenAt === null) {
    return false;
  }
  const silenceMs = now.getTime() - lastSeenAt.getTime();
  return silenceMs <= OFFLINE_AFTER_MISSED_POLLS * nextPollSeconds * 1000;
}

export interface DeviceViewLinkSummary {
  readonly id: string;
  readonly createdAt: Date;
  readonly lastUsedAt: Date | null;
}

export interface DeviceSummary {
  readonly id: string;
  readonly name: string;
  readonly hwId: string | null;
  readonly kind: DeviceKind;
  readonly kindLabel: string | null;
  readonly showsHardwareTelemetry: boolean;
  readonly emulatorHref: string | null;
  readonly createdAt: Date;
  readonly lastSeenAt: Date | null;
  readonly nextPollSeconds: number;
  readonly mode: DeviceMode;
  readonly dwellSeconds: number;
  readonly activeLayoutId: string | null;
  readonly layouts: readonly DeviceLayoutEntry[];
  readonly badge: boolean;
  readonly status: Status | null;
  readonly lastStatusAt: Date | null;
  readonly online: boolean;
  readonly thumbnail: Uint8Array | null;
  readonly viewLinks: readonly DeviceViewLinkSummary[];
}

export type PairFailureReason = 'invalid' | 'unknown' | 'expired' | 'claimed';

export type PairByCodeResult =
  | { readonly ok: true; readonly code: string }
  | {
      readonly ok: false;
      readonly code: string;
      readonly reason: PairFailureReason;
      readonly message: string;
    };

export async function pairDeviceByCode(
  db: Db,
  rawCode: string,
  now: Date,
): Promise<PairByCodeResult> {
  const code = normalisePairingCode(rawCode);
  if (!isPairingCode(code)) {
    return {
      ok: false,
      code,
      reason: 'invalid',
      message: 'Enter the six-character code shown on the device.',
    };
  }

  const outcome = await claimPairingCode(db, code, now);
  if (outcome.ok) {
    return { ok: true, code };
  }
  return {
    ok: false,
    code,
    reason: outcome.reason,
    message: messageFor(outcome.reason),
  };
}

export async function openEmulator(
  db: Db,
  deviceId: string,
  now: Date,
): Promise<string | null> {
  const device = await findDeviceById(db, deviceId);
  if (device === null || device.hwId === null) {
    return null;
  }
  if (
    !isEmulatorHwId(device.hwId) ||
    deviceKind(device.hwId, device.lastStatus?.fw) !== 'emulator'
  ) {
    return null;
  }
  await authorizeEmulatorOpen(
    db,
    {
      hwId: device.hwId,
      fw: device.lastStatus?.fw ?? `${EMULATOR_FW_PREFIX}0.1.0`,
      panel: PANEL_ID,
    },
    now,
  );
  return `${emulatorPath(device.hwId)}?resume=1`;
}

export async function openInBrowser(
  db: Db,
  deviceId: string,
  now: Date,
): Promise<string | null> {
  const device = await findDeviceById(db, deviceId);
  if (device === null) {
    return null;
  }
  const { token } = await mintViewLink(db, deviceId, now);
  return viewHref(deviceId, token, device.name);
}

function viewHref(deviceId: string, token: string, name: string): string {
  return `/display/${encodeURIComponent(deviceId)}#k=${encodeURIComponent(token)}&n=${encodeURIComponent(name)}`;
}

export async function listDevices(db: Db, now: Date): Promise<DeviceSummary[]> {
  const [rows, layoutsByDevice, viewLinksByDevice] = await Promise.all([
    db
      .select({
        id: devices.id,
        name: devices.name,
        hwId: devices.hwId,
        createdAt: devices.createdAt,
        lastSeenAt: devices.lastSeenAt,
        nextPollSeconds: devices.nextPollSeconds,
        mode: devices.mode,
        dwellSeconds: devices.dwellSeconds,
        activeLayoutId: devices.activeLayoutId,
        badge: devices.badge,
        status: devices.lastStatus,
        lastStatusAt: devices.lastStatusAt,
        thumbnail: frames.png,
      })
      .from(devices)
      .leftJoin(frames, eq(frames.deviceId, devices.id))
      .orderBy(desc(devices.createdAt)),
    listAllDeviceLayouts(db),
    listAllViewLinks(db),
  ]);

  return rows.map((row) => {
    const kind = deviceKind(row.hwId, row.status?.fw);
    return {
      ...row,
      layouts: layoutsByDevice.get(row.id) ?? [],
      kind,
      kindLabel: kindLabel(kind),
      showsHardwareTelemetry: kind === 'hardware',
      emulatorHref:
        kind === 'emulator' && row.hwId !== null
          ? `/emulator/${encodeURIComponent(row.hwId)}`
          : null,
      thumbnail: row.thumbnail === null ? null : new Uint8Array(row.thumbnail),
      online: isDeviceOnline(row.lastSeenAt, row.nextPollSeconds, now),
      viewLinks: (viewLinksByDevice.get(row.id) ?? []).map(viewLinkSummary),
    };
  });
}

function viewLinkSummary(link: DeviceViewLinkRow): DeviceViewLinkSummary {
  return {
    id: link.id,
    createdAt: link.createdAt,
    lastUsedAt: link.lastUsedAt,
  };
}

function kindLabel(kind: DeviceKind): string | null {
  switch (kind) {
    case 'browser-display':
      return 'Browser display (legacy)';
    case 'emulator':
      return 'Emulator';
    case 'hardware':
      return null;
  }
}

export async function renameDevice(
  db: Db,
  id: string,
  rawName: string,
): Promise<boolean> {
  const name = rawName.trim().slice(0, MAX_DEVICE_NAME_LENGTH);
  if (name.length === 0) {
    return false;
  }
  return renameDeviceRow(db, id, name);
}

export async function forceFullRefresh(db: Db, id: string): Promise<boolean> {
  return requestForceFull(db, id);
}

export function normalisePairingCode(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

function messageFor(reason: 'unknown' | 'expired' | 'claimed'): string {
  switch (reason) {
    case 'unknown':
      return 'No device is showing that code. Check it and try again.';
    case 'expired':
      return 'That code has expired. Ask the device for a new one.';
    case 'claimed':
      return 'That code was already used.';
  }
}
