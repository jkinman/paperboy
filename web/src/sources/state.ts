/**
 * The source-state store (web/SPEC.md → Schema → source state; → Modules →
 * Source registry).
 *
 * Each source keeps its **last good value** with the time it arrived and its
 * **last error** with the time it happened. A failure never overwrites the good
 * value, so a widget can keep showing stale data while the Sources page shows
 * what is wrong; a success clears the error.
 */

import { asc, eq, isNotNull } from 'drizzle-orm';

import type { Db } from '../db/client';
import { sourceStates } from '../db/schema';

/** One source's stored state, decoded. */
export interface SourceState {
  readonly sourceId: string;
  /** The last good value, or null before the first success or push. */
  readonly value: unknown;
  /** When the last good value arrived. */
  readonly fetchedAt: Date | null;
  /** The last error message, or null after a success. */
  readonly error: string | null;
  /** When the last error was recorded. */
  readonly errorAt: Date | null;
}

/** Every source's state, in source-id order (stable, for hashing frames). */
export async function readSourceStates(db: Db): Promise<SourceState[]> {
  const rows = await db
    .select()
    .from(sourceStates)
    .orderBy(asc(sourceStates.sourceId));
  return rows.map(decode);
}

/** One source's state, or null when it has never run. */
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

/**
 * The last good values of every source that has one, keyed by source id. This
 * is what the frame service puts in a frame's widget data, so a value changing
 * changes the frame's input hash and the next poll renders a new frame.
 */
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

/** Records a good value at `at`: it becomes the last good value, error cleared. */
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

/**
 * Records a failure at `at`, keeping the last good value and its timestamp: the
 * page shows stale data plus the error rather than a blank widget.
 */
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

/** Stores a pushed value as a good value (reporter-fed sources; #58 wires it). */
export async function recordSourcePush(
  db: Db,
  sourceId: string,
  value: unknown,
  at: Date,
): Promise<void> {
  await recordSourceSuccess(db, sourceId, value, at);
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

/** Parses a stored JSON value, tolerating a row written outside this module. */
function decodeJson(text: string | null): unknown {
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
