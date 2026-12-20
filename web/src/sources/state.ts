import { asc, eq, isNotNull } from 'drizzle-orm';

import type { Db } from '../db/client';
import { sourceStates } from '../db/schema';
import { decodeJson } from '../lib/json';

export interface SourceState {
  readonly sourceId: string;
  readonly value: unknown;
  readonly fetchedAt: Date | null;
  readonly error: string | null;
  readonly errorAt: Date | null;
}

export async function readSourceStates(db: Db): Promise<SourceState[]> {
  const rows = await db
    .select()
    .from(sourceStates)
    .orderBy(asc(sourceStates.sourceId));
  return rows.map(decode);
}

export async function readSourceState(
  db: Db,
  sourceId: string,
): Promise<SourceState | null> {
  const rows = await db
    .select()
    .from(sourceStates)
    .where(eq(sourceStates.sourceId, sourceId))
    .limit(1);
  const row = rows[0];
  return row === undefined ? null : decode(row);
}

export async function readSourceValues(
  db: Db,
): Promise<Record<string, unknown>> {
  const rows = await db
    .select({ sourceId: sourceStates.sourceId, value: sourceStates.value })
    .from(sourceStates)
    .where(isNotNull(sourceStates.value))
    .orderBy(asc(sourceStates.sourceId));

  const values: Record<string, unknown> = {};
  for (const row of rows) {
    values[row.sourceId] = decodeJson(row.value);
  }
  return values;
}

export async function recordSourceSuccess(
  db: Db,
  sourceId: string,
  value: unknown,
  at: Date,
): Promise<void> {
  const fields = { value: encodeJson(value), fetchedAt: at, error: null, errorAt: null };
  await db
    .insert(sourceStates)
    .values({ sourceId, ...fields })
    .onConflictDoUpdate({ target: sourceStates.sourceId, set: fields });
}

export async function recordSourceFailure(
  db: Db,
  sourceId: string,
  error: string,
  at: Date,
): Promise<void> {
  const fields = { error, errorAt: at };
  await db
    .insert(sourceStates)
    .values({ sourceId, value: null, fetchedAt: null, ...fields })
    .onConflictDoUpdate({ target: sourceStates.sourceId, set: fields });
}

type SourceStateRow = typeof sourceStates.$inferSelect;

function decode(row: SourceStateRow): SourceState {
  return {
    sourceId: row.sourceId,
    value: row.value === null ? null : decodeJson(row.value),
    fetchedAt: row.fetchedAt,
    error: row.error,
    errorAt: row.errorAt,
  };
}

function encodeJson(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}
