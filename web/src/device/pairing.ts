/**
 * Pairing (protocol/SPEC.md → Lifecycle → Pair, web/SPEC.md → Modules → Pairing
 * service).
 *
 * The device is the party with no credential, so pairing is two halves that
 * meet at a code:
 *
 * 1. The device posts `{hwId, fw, panel}` and is shown a six-character code
 *    (202). Posting again while it waits returns the same code, so the 5-second
 *    re-post is idempotent; the code expires 15 minutes after it was issued.
 * 2. The owner types the code into the dashboard, claiming it. The device's
 *    next post is the one that hands over `{deviceId, token}` (200), and from
 *    then on the token — stored only as a hash — authenticates every request.
 *
 * The token is minted at the moment it is handed to the device, so no plaintext
 * token is ever written to the database. A device that never collects its
 * claimed code simply posts again and starts over with a fresh code.
 */

import { randomBytes, randomUUID } from 'node:crypto';

import { and, eq, isNull } from 'drizzle-orm';
import {
  PAIRING_CODE_ALPHABET,
  PAIRING_CODE_LENGTH,
  type PairRequest,
} from 'protocol';

import type { Db } from '../db/client';
import { devices, pairingCodes, type PairingCodeRow } from '../db/schema';
import { deviceKind } from './kind';
import { hashToken } from './tokens';

/** How long a pairing code stays valid (protocol v1: 15 minutes). */
export const PAIRING_TTL_MS = 15 * 60 * 1000;

/**
 * How long an owner-authorized emulator reopen waits for the device's next
 * pairing post. Short so an unused authorization lapses instead of letting a
 * later factory reset silently reclaim the device.
 */
export const EMULATOR_OPEN_TTL_MS = 30 * 1000;

/** What the device is told when it posts a pairing request. */
export type PairingResolution =
  | {
      readonly status: 'pending';
      readonly pairingCode: string;
      readonly expiresS: number;
    }
  | {
      readonly status: 'paired';
      readonly deviceId: string;
      readonly token: string;
    };

/** The outcome of the owner claiming a code from the dashboard. */
export type ClaimOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'unknown' | 'expired' | 'claimed' };

/**
 * Resolves one `POST /devices/pair`: the same pending code while the device
 * waits, `paired` with a fresh token on the post after the code is claimed, and
 * a new code when the old one expired.
 */
export async function resolvePairRequest(
  db: Db,
  request: PairRequest,
  now: Date,
): Promise<PairingResolution> {
  const waiting = await findPairingForHwId(db, request.hwId);

  if (waiting !== null && isClaimed(waiting) && !isExpired(waiting, now)) {
    return deliverToken(db, waiting, now);
  }

  if (waiting !== null && !isExpired(waiting, now)) {
    return pending(waiting, now);
  }

  // No open pairing, or an expired one: issue a code.
  return pending(await issueCode(db, request, now), now);
}

/**
 * Authorizes an existing emulator to collect a fresh token without the owner
 * typing a code. The dashboard's Open emulator action pre-claims a short-lived
 * pairing for its hardware id, so the device's next pairing post is answered
 * with `200` and the token instead of a new code. The existing Device row keeps
 * its identity, name and settings; only its token rotates when collected.
 */
export async function authorizeEmulatorOpen(
  db: Db,
  request: PairRequest,
  now: Date,
): Promise<void> {
  await insertPairing(db, request, now, EMULATOR_OPEN_TTL_MS, now);
}

/**
 * The dashboard's claim: authorizes the code's device to collect a token. The
 * device row and its hashed token are created when the device next posts, so
 * this records authorization only — no credential exists yet.
 */
export async function claimPairingCode(
  db: Db,
  code: string,
  now: Date,
): Promise<ClaimOutcome> {
  const rows = await db
    .select()
    .from(pairingCodes)
    .where(eq(pairingCodes.code, code))
    .limit(1);
  const pairing = rows[0];
  if (pairing === undefined) {
    return { ok: false, reason: 'unknown' };
  }
  if (isClaimed(pairing)) {
    return { ok: false, reason: 'claimed' };
  }
  if (isExpired(pairing, now)) {
    return { ok: false, reason: 'expired' };
  }

  await db
    .update(pairingCodes)
    .set({ claimedAt: now })
    .where(and(eq(pairingCodes.code, code), isNull(pairingCodes.claimedAt)));
  return { ok: true };
}

/** The pairing row for a device, claimed or not, if one still exists. */
async function findPairingForHwId(
  db: Db,
  hwId: string,
): Promise<PairingCodeRow | null> {
  const rows = await db
    .select()
    .from(pairingCodes)
    .where(eq(pairingCodes.hwId, hwId))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Issues the code the device shows, replacing any expired row for the same
 * unit. Re-posting while a code is still open never reaches here, which is what
 * keeps the code stable.
 */
async function issueCode(
  db: Db,
  request: PairRequest,
  now: Date,
): Promise<PairingCodeRow> {
  return insertPairing(db, request, now, PAIRING_TTL_MS, null);
}

/** Inserts a fresh pairing row for a hardware id, replacing any previous one. */
async function insertPairing(
  db: Db,
  request: PairRequest,
  now: Date,
  ttlMs: number,
  claimedAt: Date | null,
): Promise<PairingCodeRow> {
  await db.delete(pairingCodes).where(eq(pairingCodes.hwId, request.hwId));

  const expiresAt = new Date(now.getTime() + ttlMs);
  // Six characters from a 32-letter alphabet: a collision is astronomically
  // unlikely, but the primary key would reject it, so retry rather than fail.
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const inserted = await db
      .insert(pairingCodes)
      .values({
        code: generateCode(),
        hwId: request.hwId,
        fw: request.fw,
        panel: request.panel,
        createdAt: now,
        expiresAt,
        claimedAt,
      })
      .onConflictDoNothing()
      .returning();
    if (inserted[0] !== undefined) {
      return inserted[0];
    }
  }
  throw new Error('could not allocate a unique pairing code');
}

/**
 * Mints the device's token, records it as a hash against a device and hands the
 * plaintext back for this one response. A unit that already has a device row
 * (it re-paired, or was not removed first) keeps its id and rotates its token.
 */
async function deliverToken(
  db: Db,
  pairing: PairingCodeRow,
  now: Date,
): Promise<PairingResolution> {
  const token = generateToken();
  const tokenHash = hashToken(token);

  const existing = await db
    .select()
    .from(devices)
    .where(eq(devices.hwId, pairing.hwId))
    .limit(1);

  let deviceId: string;
  if (existing[0] !== undefined) {
    deviceId = existing[0].id;
    await db.update(devices).set({ tokenHash }).where(eq(devices.id, deviceId));
  } else {
    deviceId = `device_${randomUUID()}`;
    await db.insert(devices).values({
      id: deviceId,
      name: defaultDeviceName(pairing),
      hwId: pairing.hwId,
      tokenHash,
      createdAt: now,
      lastSeenAt: null,
    });
  }

  // The claim is spent: a later post is a fresh pairing request.
  await db.delete(pairingCodes).where(eq(pairingCodes.code, pairing.code));

  return { status: 'paired', deviceId, token };
}

/**
 * A new Device's name before the owner renames it. Browser displays are named
 * in the dashboard right away; hardware and emulators keep the original
 * `New device` default. A browser display is identified by its firmware or
 * hardware-id prefix, so no schema change is needed (ADR 0011).
 */
function defaultDeviceName(pairing: PairingCodeRow): string {
  return deviceKind(pairing.hwId, pairing.fw) === 'browser-display'
    ? 'Browser display'
    : 'New device';
}

/** The 202 body for a code that is still waiting to be claimed. */
function pending(pairing: PairingCodeRow, now: Date): PairingResolution {
  return {
    status: 'pending',
    pairingCode: pairing.code,
    expiresS: secondsLeft(pairing.expiresAt, now),
  };
}

/** Whole seconds until `expiresAt`, never zero or negative in a 202. */
function secondsLeft(expiresAt: Date, now: Date): number {
  return Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000));
}

function isClaimed(pairing: PairingCodeRow): boolean {
  return pairing.claimedAt !== null;
}

function isExpired(pairing: PairingCodeRow, now: Date): boolean {
  return now.getTime() >= pairing.expiresAt.getTime();
}

/** A random six-character code, e.g. `K7PM2Q`. */
function generateCode(): string {
  const bytes = randomBytes(PAIRING_CODE_LENGTH);
  let code = '';
  for (const byte of bytes) {
    code += PAIRING_CODE_ALPHABET[byte % PAIRING_CODE_ALPHABET.length];
  }
  return code;
}

/** A random device token; only its hash is stored, so its shape is free. */
function generateToken(): string {
  return randomBytes(32).toString('base64url');
}
