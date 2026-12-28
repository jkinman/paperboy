import { randomBytes, randomUUID } from 'node:crypto';

import { asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { deviceViewLinks, type DeviceViewLinkRow } from '../db/schema';
import { hashToken } from './tokens';

export interface MintedViewLink {
  readonly id: string;
  readonly token: string;
}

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

export async function revokeViewLink(db: Db, id: string): Promise<boolean> {
  const removed = await db
    .delete(deviceViewLinks)
    .where(eq(deviceViewLinks.id, id))
    .returning({ id: deviceViewLinks.id });
  return removed.length > 0;
}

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

function generateViewToken(): string {
  return randomBytes(32).toString('base64url');
}
