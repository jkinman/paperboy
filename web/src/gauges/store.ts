import { asc } from 'drizzle-orm';

import type { Db } from '../db/client';
import { gaugeReadings } from '../db/schema';
import type { Reading } from './types';

export function gaugeIdOf(reading: Reading): string {
  return `${reading.provider}.${reading.window}`;
}

export async function recordReadings(
  db: Db,
  readings: readonly Reading[],
): Promise<void> {
  for (const reading of readings) {
    const value = {
      gaugeId: gaugeIdOf(reading),
      at: reading.at,
      reading: encodeReading(reading),
    };
    await db
      .insert(gaugeReadings)
      .values(value)
      .onConflictDoUpdate({
        target: gaugeReadings.gaugeId,
        set: { at: value.at, reading: value.reading },
      });
  }
}

export async function readLatestReadings(db: Db): Promise<Reading[]> {
  const rows = await db
    .select()
    .from(gaugeReadings)
    .orderBy(asc(gaugeReadings.gaugeId));

  const readings: Reading[] = [];
  for (const row of rows) {
    const reading = decodeReading(row.reading);
    if (reading !== null) {
      readings.push({ ...reading, at: row.at });
    }
  }
  return readings;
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
