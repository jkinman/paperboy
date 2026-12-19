/**
 * The Devices page's server-side actions (web/SPEC.md → Dashboard screens →
 * Devices, web/SPEC.md → Modules → Pairing service).
 *
 * This is the dashboard's own module behind a small interface. It lists paired
 * devices (each with its last frame's thumbnail, its online state and its view
 * links), claims a pairing code the owner read off a device's panel, and
 * manages a device once it is paired: rename, force a full refresh, open it in a
 * browser and remove.
 *
 * It wraps the pairing service (#5) — the claim authorises the device to
 * collect a token, so the device's row appears here only after it next posts —
 * and turns its terse outcome into the small, stable shape the page renders: a
 * `reason` the UI keys on and a sentence to show. The device-store mutations
 * (rename, force-full, remove) live in {@link ../device/devices} and are
 * re-exposed here in owner-facing terms.
 *
 * It takes the database and the clock as arguments, so the Devices page passes
 * the app's real ones while tests drive it against an in-memory database and a
 * fake clock.
 */

import { desc, eq } from 'drizzle-orm';
import { isPairingCode, PANEL_ID, type Status } from 'protocol';

import type { Db } from '../db/client';
import { devices, frames, type DeviceMode } from '../db/schema';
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
import { listViewLinks, mintViewLink } from '../device/view-links';
import { emulatorPath } from '../emulator/registry';

export { deviceKind, type DeviceKind };

/** The longest name the owner can give a device, so the list stays readable. */
export const MAX_DEVICE_NAME_LENGTH = 60;

/** A device is marked offline once it has missed three of its own polls. */
export const OFFLINE_AFTER_MISSED_POLLS = 3;

/**
 * Whether a device is online at `now`: it has polled, and fewer than three of
 * the poll intervals the server last sent it have passed in silence. Counting
 * that stored interval — never a fixed minute — is what keeps a device sleeping
 * through a quiet-hours-long `X-Paperboy-Next` from reading as a dead unit.
 */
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

/** One Device's view link, as the Devices page lists it (#128, ADR 0013). */
export interface DeviceViewLinkSummary {
  readonly id: string;
  readonly createdAt: Date;
  /** When a view last polled through it; null until it does. */
  readonly lastUsedAt: Date | null;
}

/** One paired device, as the Devices page shows it. */
export interface DeviceSummary {
  readonly id: string;
  readonly name: string;
  readonly hwId: string | null;
  /** Derived from the hwId and firmware prefixes, never stored. */
  readonly kind: DeviceKind;
  /** The row's kind label; null for hardware, which needs none. */
  readonly kindLabel: string | null;
  /**
   * Whether this Device reports real hardware telemetry. Browser displays and
   * emulators send fake signal, awake, wakes, reset reason, heap and battery
   * values, which the page hides.
   */
  readonly showsHardwareTelemetry: boolean;
  /** The addressable emulator page; null for hardware and browser displays. */
  readonly emulatorHref: string | null;
  readonly createdAt: Date;
  /** The last poll; null until the device has fetched a frame. */
  readonly lastSeenAt: Date | null;
  /** Seconds the server last told this device to wait between polls. */
  readonly nextPollSeconds: number;
  /** Cycling or pinned (web/SPEC.md → Cycling / pinned; #16). */
  readonly mode: DeviceMode;
  /** The layout the device is anchored on; null means its first layout. */
  readonly activeLayoutId: string | null;
  /** The device's own ordered layouts and their dwells (#114). */
  readonly layouts: readonly DeviceLayoutEntry[];
  /** Whether its frames carry the cycling/pinned badge (#17). */
  readonly badge: boolean;
  /** The last status report, or null until the device sends one. */
  readonly status: Status | null;
  /** When the last status report arrived; null until the first one. */
  readonly lastStatusAt: Date | null;
  /** Online when it has polled and has not missed three polls. */
  readonly online: boolean;
  /**
   * The frame the device last received, as a grayscale PNG for the page's
   * thumbnail; null until the device has polled a frame (#14).
   */
  readonly thumbnail: Uint8Array | null;
  /** The view links the owner minted for this Device, oldest first (#128). */
  readonly viewLinks: readonly DeviceViewLinkSummary[];
}

/** Why a code could not be claimed. `invalid` is rejected before any lookup. */
export type PairFailureReason = 'invalid' | 'unknown' | 'expired' | 'claimed';

/** What the pair-by-code form shows after a submit. */
export type PairByCodeResult =
  | { readonly ok: true; readonly code: string }
  | {
      readonly ok: false;
      readonly code: string;
      readonly reason: PairFailureReason;
      readonly message: string;
    };

/**
 * Claims the pairing code a device is showing, so the device's next post is
 * handed its token. The owner may type the code in any case and with spaces,
 * because they are reading it off a panel and typing it on a phone.
 */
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

/**
 * Prepares the dashboard's Open emulator action for one Device. The owner is
 * signed in to the dashboard, so an emulator may resume its existing Device
 * without showing a new pairing code: the pairing service is pre-authorized for
 * a short window, and the returned href asks the emulator page to start
 * immediately even when this browser has no saved record. Returns null when the
 * id is not an emulator.
 */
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

/**
 * Prepares the dashboard's Open in browser action for one Device (#128, ADR
 * 0013): mints a fresh view link and returns the URL that opens that Device as a
 * full-screen browser view. The token travels in the URL fragment so it never
 * reaches server logs, and opening a view never creates a Device. Returns null
 * when the id is not a Device.
 */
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
  return viewHref(deviceId, token);
}

/** The `/display/<deviceId>#k=<token>` URL one view link opens. */
function viewHref(deviceId: string, token: string): string {
  return `/display/${encodeURIComponent(deviceId)}#k=${encodeURIComponent(token)}`;
}

/**
 * Every paired device, newest first, each marked online or offline at `now`
 * and carrying its last frame's thumbnail. The thumbnail is the PNG the frame
 * service stored for the last frame actually sent to the device, so what the
 * owner sees is what is on the panel right now.
 */
export async function listDevices(db: Db, now: Date): Promise<DeviceSummary[]> {
  const [rows, layoutsByDevice] = await Promise.all([
    db
      .select({
        id: devices.id,
        name: devices.name,
        hwId: devices.hwId,
        createdAt: devices.createdAt,
        lastSeenAt: devices.lastSeenAt,
        nextPollSeconds: devices.nextPollSeconds,
        mode: devices.mode,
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
  ]);
  const viewLinksByDevice = await loadViewLinks(
    db,
    rows.map((row) => row.id),
  );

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
      viewLinks: viewLinksByDevice.get(row.id) ?? [],
    };
  });
}

/**
 * One Device's view links as the page lists them, keyed by device id. It reads
 * each Device through the view-link module's own small interface (#128), so the
 * stored token hash stays behind that boundary.
 */
async function loadViewLinks(
  db: Db,
  deviceIds: readonly string[],
): Promise<Map<string, DeviceViewLinkSummary[]>> {
  const entries = await Promise.all(
    deviceIds.map(async (id) => {
      const links = await listViewLinks(db, id);
      return [
        id,
        links.map((link) => ({
          id: link.id,
          createdAt: link.createdAt,
          lastUsedAt: link.lastUsedAt,
        })),
      ] as const;
    }),
  );
  return new Map(entries);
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

/**
 * Renames a device, normalising the name the owner typed (web/SPEC.md → Device
 * management → Rename). The name is trimmed and length-capped so the list stays
 * readable; a blank name is refused rather than written. Returns whether the
 * device was renamed.
 */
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

/**
 * Asks the server to answer the device's next poll with a full `gray2` refresh,
 * so the owner can clear ghosting remotely (web/SPEC.md → Device management →
 * Force full refresh). Returns whether the device exists.
 */
export async function forceFullRefresh(db: Db, id: string): Promise<boolean> {
  return requestForceFull(db, id);
}

/** Upper-cased with whitespace removed, matching how codes are written. */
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
