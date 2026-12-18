/**
 * The Devices page's server-side actions (web/SPEC.md → Dashboard screens →
 * Devices, web/SPEC.md → Modules → Pairing service).
 *
 * This is the dashboard's own module behind a small interface: it lists paired
 * devices and claims a pairing code the owner read off a device's panel. It
 * wraps the pairing service (#5) — the claim authorises the device to collect a
 * token, so the device's row appears here only after it next posts — and turns
 * its terse outcome into the small, stable shape the page renders: a `reason`
 * the UI keys on and a sentence to show.
 *
 * It takes the database and the clock as arguments, so the Devices page passes
 * the app's real ones while tests drive it against an in-memory database and a
 * fake clock.
 */

import { desc } from 'drizzle-orm';
import type { Status } from 'protocol';

import type { Db } from '../db/client';
import { devices, type DeviceMode } from '../db/schema';
import { claimPairingCode } from '../device/pairing';

/** A code is exactly six of the characters the panel shows. */
export const PAIRING_CODE_PATTERN = /^[A-Z0-9]{6}$/;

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

/** One paired device, as the Devices page shows it. */
export interface DeviceSummary {
  readonly id: string;
  readonly name: string;
  readonly hwId: string | null;
  readonly createdAt: Date;
  /** The last poll; null until the device has fetched a frame. */
  readonly lastSeenAt: Date | null;
  /** Seconds the server last told this device to wait between polls. */
  readonly nextPollSeconds: number;
  /** Cycling or pinned (web/SPEC.md → Cycling / pinned; #16). */
  readonly mode: DeviceMode;
  /** The layout the device is anchored on; null means its rotation's first. */
  readonly activeLayoutId: string | null;
  /** Whether its frames carry the cycling/pinned badge (#17). */
  readonly badge: boolean;
  /** The last status report, or null until the device sends one. */
  readonly status: Status | null;
  /** When the last status report arrived; null until the first one. */
  readonly lastStatusAt: Date | null;
  /** Online when it has polled and has not missed three polls. */
  readonly online: boolean;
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
  if (!PAIRING_CODE_PATTERN.test(code)) {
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

/** Every paired device, newest first, each marked online or offline at `now`. */
export async function listDevices(db: Db, now: Date): Promise<DeviceSummary[]> {
  const rows = await db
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
    })
    .from(devices)
    .orderBy(desc(devices.createdAt));

  return rows.map((row) => ({
    ...row,
    online: isDeviceOnline(row.lastSeenAt, row.nextPollSeconds, now),
  }));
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
