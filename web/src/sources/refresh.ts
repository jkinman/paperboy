import type { Db } from '../db/client';
import type { SourceFetcher, SourceFetchers } from '../api/deps';
import { recordReadings } from '../gauges';
import { readSettings } from '../settings/settings';
import { readSourceStates, recordSourceFailure, recordSourceSuccess } from './state';
import type { SourceRegistry } from './registry';

export type SourceRunStatus = 'fetched' | 'failed' | 'skipped';

export interface SourceRunResult {
  readonly id: string;
  readonly status: SourceRunStatus;
  readonly error?: string;
}

export interface RefreshSourcesOptions {
  readonly db: Db;
  readonly now: Date;
  readonly sources: SourceRegistry;
  readonly fetchers: SourceFetchers;
}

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
      continue;
    }

    const fetcher: SourceFetcher | undefined = fetchers[id];
    const lastFetchedAt = states.get(id)?.fetchedAt ?? null;
    if (fetcher === undefined || !isDue(lastFetchedAt, intervalMs, now)) {
      results.push({ id, status: 'skipped' });
      continue;
    }

    try {
      const value = await fetcher({ settings, now });
      const validated = definition.schema?.safeParse(value);
      if (validated !== undefined && !validated.success) {
        await recordSourceFailure(db, id, validated.error.message, now);
        results.push({ id, status: 'failed', error: validated.error.message });
        continue;
      }
      await recordSourceSuccess(db, id, value, now);
      const readings = definition.readings?.(value, now) ?? [];
      if (readings.length > 0) {
        await recordReadings(db, readings, now);
      }
      results.push({ id, status: 'fetched' });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      await recordSourceFailure(db, id, message, now);
      results.push({ id, status: 'failed', error: message });
    }
  }

  return results;
}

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
