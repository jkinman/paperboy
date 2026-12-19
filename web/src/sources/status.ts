import type { Db } from '../db/client';
import { readSourceStates } from './state';
import type { SourceRegistry } from './registry';

export interface SourceStatus {
  readonly id: string;
  readonly intervalMs: number | null;
  readonly pushFed: boolean;
  readonly lastFetchedAt: Date | null;
  readonly lastError: string | null;
  readonly lastErrorAt: Date | null;
  readonly sample: unknown;
  readonly missingCredentials: readonly string[];
}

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
