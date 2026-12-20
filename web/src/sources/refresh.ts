import type { Db } from '../db/client';
import type { SourceFetcher, SourceFetchers } from '../api/deps';
import { recordReadings } from '../gauges';
import { readSettings, type Settings } from '../settings/settings';
import { readSourceStates, recordSourceFailure, recordSourceSuccess } from './state';
import type { SourceDefinition, SourceRegistry } from './registry';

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
      await recordReadings(db, readings);
    }
    return { id, status: 'fetched' };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    await recordSourceFailure(db, id, message, now);
    return { id, status: 'failed', error: message };
  }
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
