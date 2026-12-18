/**
 * The Sources page's data (web/SPEC.md → Dashboard screens → Sources: "Each
 * source's status: last fetch, last error, sample data. Credentials live in
 * Doppler; the page shows which are missing").
 *
 * One read turns the registry plus the stored state into exactly what the page
 * renders: the sample value, when it was fetched, the last error and which of
 * the source's credentials the environment is missing. It is a plain read, so
 * the page can call it directly and tests can call it with their own registry
 * and environment.
 */

import type { Db } from '../db/client';
import { readSourceStates } from './state';
import type { SourceRegistry } from './registry';

/** One source's status, as the Sources page shows it. */
export interface SourceStatus {
  readonly id: string;
  /** The refresh interval in ms; null for a push-fed source. */
  readonly intervalMs: number | null;
  /** Whether the source waits for pushes instead of being fetched. */
  readonly pushFed: boolean;
  readonly lastFetchedAt: Date | null;
  readonly lastError: string | null;
  readonly lastErrorAt: Date | null;
  /** The last good value, shown as sample data; null before the first success. */
  readonly sample: unknown;
  /** Credential names the environment does not have. */
  readonly missingCredentials: readonly string[];
}

/** Every source's status, in registry order. */
export async function listSourceStatuses(
  db: Db,
  sources: SourceRegistry,
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<SourceStatus[]> {
  const states = new Map(
    (await readSourceStates(db)).map((state) => [state.sourceId, state]),
  );

  return sources.definitions().map((definition) => {
    const state = states.get(definition.id);
    return {
      id: definition.id,
      intervalMs: definition.intervalMs ?? null,
      pushFed: definition.intervalMs === undefined,
      lastFetchedAt: state?.fetchedAt ?? null,
      lastError: state?.error ?? null,
      lastErrorAt: state?.errorAt ?? null,
      sample: state?.value ?? null,
      missingCredentials: (definition.credentials ?? []).filter(
        (name) => !env[name],
      ),
    };
  });
}
