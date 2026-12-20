/**
 * The cron refresh (web/SPEC.md → Pipeline: "Cron, every minute: refresh each
 * source that is due, then mark affected frames stale").
 *
 * A source is **due** when its interval has elapsed since its last good fetch.
 * A due source is fetched, its value (or its failure) recorded; a source that is
 * not due, or push-fed, is left alone. Fetchers are injected and the clock is
 * passed in, so the whole run is deterministic in tests.
 *
 * "Mark dependent frames stale" needs no separate flag: a source's value is part
 * of the frame's inputs, so storing a new value changes the frame's input hash
 * and the device's next poll renders a new frame.
 */

import type { Db } from '../db/client';
import type { SourceFetcher, SourceFetchers } from '../api/deps';
import { recordReadings } from '../gauges';
import { readSettings, type Settings } from '../settings/settings';
import { readSourceStates, recordSourceFailure, recordSourceSuccess } from './state';
import type { SourceDefinition, SourceRegistry } from './registry';

/** What happened to one source on a tick. */
export type SourceRunStatus = 'fetched' | 'failed' | 'skipped';

/** The outcome of trying one source, in registry order. */
export interface SourceRunResult {
  readonly id: string;
  readonly status: SourceRunStatus;
  /** The error message when the run failed. */
  readonly error?: string;
}

/** Everything a refresh needs: the database, the instant, the sources and fetchers. */
export interface RefreshSourcesOptions {
  readonly db: Db;
  /** The tick's instant, taken from the injected clock. */
  readonly now: Date;
  readonly sources: SourceRegistry;
  readonly fetchers: SourceFetchers;
}

/**
 * Refreshes every source that is due, in registry order, and reports what each
 * did. One failing source never stops the others.
 */
export async function refreshDueSources(
  options: RefreshSourcesOptions,
): Promise<SourceRunResult[]> {
  const { db, now, sources, fetchers } = options;
  const settings = await readSettings(db);
  const states = new Map(
    (await readSourceStates(db)).map((state) => [state.sourceId, state]),
  );

  const results: SourceRunResult[] = [];

  for (const definition of sources.definitions()) {
    const { id, intervalMs } = definition;
    if (intervalMs === undefined) {
      // Push-fed: it waits for a push rather than being fetched.
      continue;
    }

    const fetcher: SourceFetcher | undefined = fetchers[id];
    const lastFetchedAt = states.get(id)?.fetchedAt ?? null;
    if (fetcher === undefined || !isDue(lastFetchedAt, intervalMs, now)) {
      results.push({ id, status: 'skipped' });
      continue;
    }

    results.push(
      await runSource(db, definition, fetcher, settings, states.get(id)?.value ?? undefined, now),
    );
  }

  return results;
}

export async function refreshSourceNow(
  options: RefreshSourcesOptions & { readonly id: string },
): Promise<SourceRunResult> {
  const { db, now, sources, fetchers, id } = options;
  const definition = sources.definitions().find((candidate) => candidate.id === id);
  const fetcher = fetchers[id];
  if (definition === undefined || fetcher === undefined) {
    return { id, status: 'skipped' };
  }
  const settings = await readSettings(db);
  const previous = (await readSourceStates(db)).find((state) => state.sourceId === id)?.value;
  return runSource(db, definition, fetcher, settings, previous ?? undefined, now);
}

async function runSource(
  db: Db,
  definition: SourceDefinition,
  fetcher: SourceFetcher,
  settings: Settings,
  previous: unknown,
  now: Date,
): Promise<SourceRunResult> {
  const { id } = definition;
  try {
    const value = await fetcher({ settings, now, previous });
    const validated = definition.schema?.safeParse(value);
    if (validated !== undefined && !validated.success) {
      await recordSourceFailure(db, id, validated.error.message, now);
      return { id, status: 'failed', error: validated.error.message };
    }
    await recordSourceSuccess(db, id, value, now);
    const readings = definition.readings?.(value, now) ?? [];
    if (readings.length > 0) {
      await recordReadings(db, readings, now);
    }
    return { id, status: 'fetched' };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    await recordSourceFailure(db, id, message, now);
    return { id, status: 'failed', error: message };
  }
}

/** Whether a source fetched at `lastFetchedAt` is due again at `now`. */
function isDue(
  lastFetchedAt: Date | null,
  intervalMs: number,
  now: Date,
): boolean {
  if (lastFetchedAt === null) {
    return true;
  }
  return now.getTime() - lastFetchedAt.getTime() >= intervalMs;
}
