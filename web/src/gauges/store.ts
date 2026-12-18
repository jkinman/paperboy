/**
 * Storing gauge readings (web/SPEC.md → Modules → Usage/gauge model, → Pipeline
 * → Readings history: "gauge readings are stored at most once every 5 minutes
 * per allowance, and pruned after 90 days").
 *
 * A provider's source calls {@link recordReadings} with the readings it has; the
 * model stores at most one per gauge per five minutes (a reading closer than
 * five minutes to the last stored one coalesces into it, the newest value and
 * instant winning) and prunes anything older than ninety days. Reading back is a
 * plain query, so a widget or a test can ask for a gauge's history.
 */

import { and, asc, desc, eq, gt, gte, lt, max } from 'drizzle-orm';

import type { Db } from '../db/client';
import { gaugeReadings } from '../db/schema';
import type { Reading } from './types';

/** Readings closer than this to the last stored one coalesce into it. */
export const READING_COALESCE_MS = 5 * 60_000;

/** Readings older than this are pruned. */
export const READING_RETENTION_MS = 90 * 24 * 60 * 60_000;

/** The gauge a reading belongs to: `provider.window`, e.g. `anthropic.week`. */
export function gaugeIdOf(reading: Reading): string {
  return `${reading.provider}.${reading.window}`;
}

/** What to read: one gauge's history, or every gauge's, since an instant. */
export interface ReadReadingsOptions {
  readonly gaugeId?: string;
  /** Only readings at or after this instant. */
  readonly since?: Date;
}

/**
 * Records `readings`, coalescing each into its gauge's open five-minute cluster
 * and pruning anything older than ninety days relative to `now`. Never throws
 * on a reading; a caller (a source, the cron) records what it has.
 */
export async function recordReadings(
  db: Db,
  readings: readonly Reading[],
  now: Date,
): Promise<void> {
  for (const reading of readings) {
    await recordReading(db, reading);
  }
  await pruneReadings(db, now);
}

/** Reads stored readings, oldest first, in gauge-id order. */
export async function readReadings(
  db: Db,
  options: ReadReadingsOptions = {},
): Promise<Reading[]> {
  const conditions = [];
  if (options.gaugeId !== undefined) {
    conditions.push(eq(gaugeReadings.gaugeId, options.gaugeId));
  }
  if (options.since !== undefined) {
    conditions.push(gte(gaugeReadings.at, options.since));
  }

  const rows = await db
    .select()
    .from(gaugeReadings)
    .where(conditions.length === 0 ? undefined : and(...conditions))
    .orderBy(asc(gaugeReadings.gaugeId), asc(gaugeReadings.at));

  const readings: Reading[] = [];
  for (const row of rows) {
    const reading = decodeReading(row.reading);
    // The row's `at` is authoritative.
    if (reading !== null) {
      readings.push({ ...reading, at: row.at });
    }
  }
  return readings;
}

/** Deletes readings older than ninety days before `now`. */
export async function pruneReadings(db: Db, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - READING_RETENTION_MS);
  await db.delete(gaugeReadings).where(lt(gaugeReadings.at, cutoff));
}

/**
 * The newest reading of every gauge, one per gauge. A gauge with no recent
 * reading still appears here, which is what keeps stale data visible.
 */
export async function readLatestReadings(db: Db): Promise<Reading[]> {
  const grouped = await db
    .select({
      gaugeId: gaugeReadings.gaugeId,
      at: max(gaugeReadings.at).as('at'),
    })
    .from(gaugeReadings)
    .groupBy(gaugeReadings.gaugeId);

  const latest: Reading[] = [];
  for (const row of grouped) {
    if (row.at === null) {
      continue;
    }
    const found = await db
      .select()
      .from(gaugeReadings)
      .where(
        and(
          eq(gaugeReadings.gaugeId, row.gaugeId),
          eq(gaugeReadings.at, row.at),
        ),
      )
      .limit(1);
    const stored = found[0];
    if (stored === undefined) {
      continue;
    }
    const reading = decodeReading(stored.reading);
    if (reading !== null) {
      latest.push({ ...reading, at: stored.at });
    }
  }

  return latest.sort((a, b) => {
    const byGauge = gaugeIdOf(a).localeCompare(gaugeIdOf(b));
    return byGauge !== 0 ? byGauge : a.at.getTime() - b.at.getTime();
  });
}

/** Stores one reading, merging it into its open cluster or opening a new one. */
async function recordReading(db: Db, reading: Reading): Promise<void> {
  const gaugeId = gaugeIdOf(reading);
  const clusterStart = new Date(reading.at.getTime() - READING_COALESCE_MS);

  const open = await db
    .select()
    .from(gaugeReadings)
    .where(
      and(
        eq(gaugeReadings.gaugeId, gaugeId),
        // Strictly inside the window, so a reading exactly five minutes after
        // the last stored one begins a new cluster.
        gt(gaugeReadings.at, clusterStart),
      ),
    )
    .orderBy(desc(gaugeReadings.at))
    .limit(1);

  const existing = open[0];
  if (existing !== undefined) {
    // The newest value and instant win, so stored readings stay at least five
    // minutes apart.
    await db
      .update(gaugeReadings)
      .set({ at: reading.at, reading: encodeReading(reading) })
      .where(
        and(
          eq(gaugeReadings.gaugeId, gaugeId),
          eq(gaugeReadings.at, existing.at),
        ),
      );
    return;
  }

  const value = { gaugeId, at: reading.at, reading: encodeReading(reading) };
  await db
    .insert(gaugeReadings)
    .values(value)
    .onConflictDoUpdate({
      target: [gaugeReadings.gaugeId, gaugeReadings.at],
      set: { reading: value.reading },
    });
}

/** JSON-encodes a reading (dates become ISO strings). */
function encodeReading(reading: Reading): string {
  return JSON.stringify(reading);
}

/** Parses a stored reading, or null when the row is not a reading. */
function decodeReading(text: string): Reading | null {
  let value: unknown;
  try {
    value = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const record = value as Record<string, unknown>;
  const provider = record.provider;
  const window = record.window;
  const label = record.label;
  const at = toDate(record.at);
  if (
    typeof provider !== 'string' ||
    typeof window !== 'string' ||
    typeof label !== 'string' ||
    at === null
  ) {
    return null;
  }

  if (record.kind === 'allowance') {
    const limit = toNumber(record.limit);
    const used = toNumber(record.used);
    const resetsAt = toDate(record.resetsAt);
    if (limit === null || used === null || resetsAt === null) {
      return null;
    }
    return { kind: 'allowance', provider, window, label, at, limit, used, resetsAt };
  }

  if (record.kind === 'balance') {
    const balance = toNumber(record.balance);
    const topUp = toNumber(record.topUp);
    if (balance === null || topUp === null) {
      return null;
    }
    return {
      kind: 'balance',
      provider,
      window,
      label,
      at,
      balance,
      topUp,
      resetsAt: toDate(record.resetsAt),
    };
  }

  return null;
}

function toNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function toDate(value: unknown): Date | null {
  if (value === null || value === undefined) {
    return null;
  }
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}
