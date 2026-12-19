import { and, asc, desc, eq, gt, gte, lt, max } from 'drizzle-orm';

import type { Db } from '../db/client';
import { gaugeReadings } from '../db/schema';
import type { Reading } from './types';

export const READING_COALESCE_MS = 5 * 60_000;

export const READING_RETENTION_MS = 90 * 24 * 60 * 60_000;

export function gaugeIdOf(reading: Reading): string {
  return `${reading.provider}.${reading.window}`;
}

export interface ReadReadingsOptions {
  readonly gaugeId?: string;
  readonly since?: Date;
}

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
    if (reading !== null) {
      readings.push({ ...reading, at: row.at });
    }
  }
  return readings;
}

export async function pruneReadings(db: Db, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - READING_RETENTION_MS);
  await db.delete(gaugeReadings).where(lt(gaugeReadings.at, cutoff));
}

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

async function recordReading(db: Db, reading: Reading): Promise<void> {
  const gaugeId = gaugeIdOf(reading);
  const clusterStart = new Date(reading.at.getTime() - READING_COALESCE_MS);

  const open = await db
    .select()
    .from(gaugeReadings)
    .where(
      and(
        eq(gaugeReadings.gaugeId, gaugeId),
        gt(gaugeReadings.at, clusterStart),
      ),
    )
    .orderBy(desc(gaugeReadings.at))
    .limit(1);

  const existing = open[0];
  if (existing !== undefined) {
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

function encodeReading(reading: Reading): string {
  return JSON.stringify(reading);
}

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
