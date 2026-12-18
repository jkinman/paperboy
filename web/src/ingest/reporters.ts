/**
 * Reporter tokens and per-machine pushes (web/SPEC.md → Modules → Ingest
 * service, → Dashboard screens → Reporters).
 *
 * The owner's Reporters screen creates one token per machine and can revoke it;
 * the reporter on that machine pushes with `Authorization: Bearer <token>`.
 * Like device tokens, a reporter token is random and stored **only as a hash**,
 * and every lookup hashes the presented token and matches on the hash — so a
 * database leak can't be replayed. Revoking is deleting the row, which also
 * takes that machine's stored pushes with it.
 *
 * A push replaces this machine's last value for one source; other machines'
 * values are untouched, so the source can add them together. The store keeps
 * the raw JSON body, so combining and mapping live with the source definition
 * rather than here.
 */

import { randomBytes, randomUUID } from 'node:crypto';

import { asc, desc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import {
  reporterPushes,
  reporters,
  type ReporterRow,
} from '../db/schema';
import { hashToken } from '../device/tokens';
import type { IngestPushSample } from '../sources/registry';

/** The longest name the owner can give a machine, so the list stays readable. */
export const MAX_REPORTER_NAME_LENGTH = 60;

/** A reporter as the Reporters screen lists it (never its token). */
export interface ReporterSummary {
  readonly id: string;
  readonly name: string;
  readonly createdAt: Date;
  /** When this machine last pushed; null until it does. */
  readonly lastPushAt: Date | null;
}

/** A freshly created reporter: the only time the plaintext token is available. */
export interface CreatedReporter extends ReporterSummary {
  /** The bearer token; shown once and stored only as a hash after this. */
  readonly token: string;
}

/**
 * Creates a token for one machine and returns the plaintext, which is never
 * stored. A blank name becomes a plain `Reporter`, so creating a token is never
 * blocked on the label.
 */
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

/** Every reporter, newest first, as the Reporters screen shows them. */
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

/** Revokes a reporter, so its next push is a `401`. Returns whether it existed. */
export async function revokeReporter(db: Db, id: string): Promise<boolean> {
  const removed = await db
    .delete(reporters)
    .where(eq(reporters.id, id))
    .returning({ id: reporters.id });
  return removed.length > 0;
}

/** The reporter holding this token, or null when no reporter matches. */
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

/**
 * Stores one machine's last value for one source at `at`, replacing whatever it
 * pushed before, and records that it pushed. Other machines are untouched.
 */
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

/** Every machine's last push for one source, oldest first, for combining. */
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

/** Trimmed and length-capped; a blank name becomes a plain `Reporter`. */
function normaliseReporterName(raw: string): string {
  const name = raw.trim().slice(0, MAX_REPORTER_NAME_LENGTH);
  return name.length === 0 ? 'Reporter' : name;
}

function encodeJson(value: unknown): string {
  return JSON.stringify(value ?? null);
}

function decodeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
