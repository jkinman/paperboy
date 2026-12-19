/**
 * View links (ADR 0013, web/SPEC.md → View links).
 *
 * A view link is a revocable credential that lets a browser read one Device's
 * current frame and press its Next/Mode keys, without being that Device. Like a
 * device token it is returned as plaintext exactly once and stored only as its
 * hash, so a database leak can't replay it; revoking one deletes its row.
 *
 * The endpoints that use these ({@link ../api/view}) are deliberately read-only
 * about the Device's own state. A poll touches only `lastUsedAt` here — never
 * the Device's frame, last-seen, poll interval, status or force-full, which the
 * refresh planner diffs against.
 */

import { randomBytes, randomUUID } from 'node:crypto';

import { asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { deviceViewLinks, type DeviceViewLinkRow } from '../db/schema';
import { hashToken } from './tokens';

/** A freshly minted view link: the plaintext token is returned here only. */
export interface MintedViewLink {
  readonly id: string;
  /** The plaintext bearer token, shown once and never stored. */
  readonly token: string;
}

/**
 * Mints a view link for a Device: the plaintext token comes back for this one
 * response and only its hash is stored. The link is a fresh credential each
 * time (a Device can hold several), so minting never disturbs another.
 */
export async function mintViewLink(
  db: Db,
  deviceId: string,
  now: Date,
): Promise<MintedViewLink> {
  const token = generateViewToken();
  const id = `view_${randomUUID()}`;
  await db.insert(deviceViewLinks).values({
    id,
    deviceId,
    tokenHash: hashToken(token),
    createdAt: now,
    lastUsedAt: null,
  });
  return { id, token };
}

/**
 * The link holding this token, or null when no live link matches. A revoked or
 * unknown token simply finds no row; nothing is marked as revoked.
 */
export async function findViewLinkByToken(
  db: Db,
  token: string,
): Promise<DeviceViewLinkRow | null> {
  const rows = await db
    .select()
    .from(deviceViewLinks)
    .where(eq(deviceViewLinks.tokenHash, hashToken(token)))
    .limit(1);
  return rows[0] ?? null;
}

/** One Device's view links, oldest first, for the dashboard's list and Revoke. */
export async function listViewLinks(
  db: Db,
  deviceId: string,
): Promise<DeviceViewLinkRow[]> {
  return db
    .select()
    .from(deviceViewLinks)
    .where(eq(deviceViewLinks.deviceId, deviceId))
    .orderBy(asc(deviceViewLinks.createdAt));
}

/**
 * Every Device's view links in one query, keyed by device id, each Device's
 * links oldest first. Devices with none are absent from the map; callers
 * default them to an empty list.
 */
export async function listAllViewLinks(
  db: Db,
): Promise<Map<string, DeviceViewLinkRow[]>> {
  const rows = await db
    .select()
    .from(deviceViewLinks)
    .orderBy(asc(deviceViewLinks.createdAt));

  const byDevice = new Map<string, DeviceViewLinkRow[]>();
  for (const row of rows) {
    const links = byDevice.get(row.deviceId) ?? [];
    links.push(row);
    byDevice.set(row.deviceId, links);
  }
  return byDevice;
}

/** Revokes a view link by deleting its row. Returns whether one was removed. */
export async function revokeViewLink(db: Db, id: string): Promise<boolean> {
  const removed = await db
    .delete(deviceViewLinks)
    .where(eq(deviceViewLinks.id, id))
    .returning({ id: deviceViewLinks.id });
  return removed.length > 0;
}

/**
 * Records that a view polled at `at`. This is the only write a view poll makes,
 * so the Device's own frame and poll state stay exactly as its hardware left
 * them (ADR 0013).
 */
export async function touchViewLink(
  db: Db,
  id: string,
  at: Date,
): Promise<void> {
  await db
    .update(deviceViewLinks)
    .set({ lastUsedAt: at })
    .where(eq(deviceViewLinks.id, id));
}

/** A random view token, the same shape and entropy as a device token. */
function generateViewToken(): string {
  return randomBytes(32).toString('base64url');
}
