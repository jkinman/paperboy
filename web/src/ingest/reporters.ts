import { randomBytes, randomUUID } from 'node:crypto';

import { asc, desc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import {
  reporterPushes,
  reporters,
  type ReporterRow,
} from '../db/schema';
import { hashToken } from '../device/tokens';
import { decodeJson } from '../lib/json';
import type { IngestPushSample } from '../sources/registry';

export const MAX_REPORTER_NAME_LENGTH = 60;

export interface ReporterSummary {
  readonly id: string;
  readonly name: string;
  readonly createdAt: Date;
  readonly lastPushAt: Date | null;
}

export interface CreatedReporter extends ReporterSummary {
  readonly token: string;
}

export async function createReporter(
  db: Db,
  name: string,
  now: Date,
): Promise<CreatedReporter> {
  const token = randomBytes(32).toString('base64url');
  const created = await db
    .insert(reporters)
    .values({
      id: `reporter_${randomUUID()}`,
      name: normaliseReporterName(name),
      tokenHash: hashToken(token),
      createdAt: now,
      lastPushAt: null,
    })
    .returning();
  const row = created[0]!;
  return {
    id: row.id,
    name: row.name,
    token,
    createdAt: row.createdAt,
    lastPushAt: row.lastPushAt,
  };
}

export async function listReporters(db: Db): Promise<ReporterSummary[]> {
  const rows = await db
    .select({
      id: reporters.id,
      name: reporters.name,
      createdAt: reporters.createdAt,
      lastPushAt: reporters.lastPushAt,
    })
    .from(reporters)
    .orderBy(desc(reporters.createdAt));
  return rows;
}

export async function revokeReporter(db: Db, id: string): Promise<boolean> {
  const removed = await db
    .delete(reporters)
    .where(eq(reporters.id, id))
    .returning({ id: reporters.id });
  return removed.length > 0;
}

export async function findReporterByToken(
  db: Db,
  token: string,
): Promise<ReporterRow | null> {
  const rows = await db
    .select()
    .from(reporters)
    .where(eq(reporters.tokenHash, hashToken(token)))
    .limit(1);
  return rows[0] ?? null;
}

export async function storeReporterPush(
  db: Db,
  reporterId: string,
  sourceId: string,
  value: unknown,
  at: Date,
): Promise<void> {
  const encoded = encodeJson(value);
  await db
    .insert(reporterPushes)
    .values({ reporterId, sourceId, value: encoded, at })
    .onConflictDoUpdate({
      target: [reporterPushes.reporterId, reporterPushes.sourceId],
      set: { value: encoded, at },
    });
  await db
    .update(reporters)
    .set({ lastPushAt: at })
    .where(eq(reporters.id, reporterId));
}

export async function readReporterPushes(
  db: Db,
  sourceId: string,
): Promise<IngestPushSample[]> {
  const rows = await db
    .select()
    .from(reporterPushes)
    .where(eq(reporterPushes.sourceId, sourceId))
    .orderBy(asc(reporterPushes.at));
  return rows.map((row) => ({ value: decodeJson(row.value), at: row.at }));
}

function normaliseReporterName(raw: string): string {
  const name = raw.trim().slice(0, MAX_REPORTER_NAME_LENGTH);
  return name.length === 0 ? 'Reporter' : name;
}

function encodeJson(value: unknown): string {
  return JSON.stringify(value ?? null);
}
