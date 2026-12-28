import { randomBytes, randomUUID } from 'node:crypto';

import { and, eq, isNull } from 'drizzle-orm';
import {
  PAIRING_CODE_ALPHABET,
  PAIRING_CODE_LENGTH,
  type PairRequest,
} from 'protocol';

import type { Db } from '../db/client';
import { devices, pairingCodes, type PairingCodeRow } from '../db/schema';
import { hashToken } from './tokens';

export const PAIRING_TTL_MS = 15 * 60 * 1000;

export const EMULATOR_OPEN_TTL_MS = 30 * 1000;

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

export type ClaimOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'unknown' | 'expired' | 'claimed' };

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

  return pending(await issueCode(db, request, now), now);
}

export async function authorizeEmulatorOpen(
  db: Db,
  request: PairRequest,
  now: Date,
): Promise<void> {
  await insertPairing(db, request, now, EMULATOR_OPEN_TTL_MS, now);
}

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

async function issueCode(
  db: Db,
  request: PairRequest,
  now: Date,
): Promise<PairingCodeRow> {
  return insertPairing(db, request, now, PAIRING_TTL_MS, null);
}

async function insertPairing(
  db: Db,
  request: PairRequest,
  now: Date,
  ttlMs: number,
  claimedAt: Date | null,
): Promise<PairingCodeRow> {
  await db.delete(pairingCodes).where(eq(pairingCodes.hwId, request.hwId));

  const expiresAt = new Date(now.getTime() + ttlMs);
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
      name: 'New device',
      hwId: pairing.hwId,
      tokenHash,
      createdAt: now,
      lastSeenAt: null,
    });
  }

  await db.delete(pairingCodes).where(eq(pairingCodes.code, pairing.code));

  return { status: 'paired', deviceId, token };
}

function pending(pairing: PairingCodeRow, now: Date): PairingResolution {
  return {
    status: 'pending',
    pairingCode: pairing.code,
    expiresS: secondsLeft(pairing.expiresAt, now),
  };
}

function secondsLeft(expiresAt: Date, now: Date): number {
  return Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000));
}

function isClaimed(pairing: PairingCodeRow): boolean {
  return pairing.claimedAt !== null;
}

function isExpired(pairing: PairingCodeRow, now: Date): boolean {
  return now.getTime() >= pairing.expiresAt.getTime();
}

function generateCode(): string {
  const bytes = randomBytes(PAIRING_CODE_LENGTH);
  let code = '';
  for (const byte of bytes) {
    code += PAIRING_CODE_ALPHABET[byte % PAIRING_CODE_ALPHABET.length];
  }
  return code;
}

function generateToken(): string {
  return randomBytes(32).toString('base64url');
}
