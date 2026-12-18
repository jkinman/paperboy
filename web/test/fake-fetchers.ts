/**
 * Fake source fetchers for tests (web/SPEC.md, Testing Decisions).
 *
 * Sources fetch from the network in production; tests never do. A test programs
 * the value (or the failure) each source returns, and can assert which sources
 * the server asked for through {@link FakeFetchers.calls}. The registry is keyed
 * by source id, so a test states exactly the sources it cares about.
 */

import type {
  SourceFetcher,
  SourceFetchers,
} from '../src/api/deps';

/** A programmable set of source fetchers, recording the ids it was called for. */
export interface FakeFetchers {
  /** The seams the server receives: a plain record of source id → fetcher. */
  readonly fetchers: SourceFetchers;
  /** The source ids the server fetched, in call order. */
  readonly calls: readonly string[];
  /** Programs `id` to return `value` (a fixed, successfully fetched result). */
  value(id: string, value: unknown): void;
  /** Programs `id` to fail with `error`. */
  fail(id: string, error: unknown): void;
  /** Programs `id` with an arbitrary fetcher. */
  set(id: string, fetcher: SourceFetcher): void;
  /** Forgets every programmed source and the recorded calls. */
  reset(): void;
}

/** Creates an empty set of fake fetchers, optionally pre-programmed with ids. */
export function createFakeFetchers(ids: readonly string[] = []): FakeFetchers {
  const fetchers: Record<string, SourceFetcher> = {};
  const calls: string[] = [];

  const api: FakeFetchers = {
    fetchers,
    calls,
    set(id, fetcher) {
      fetchers[id] = async (context) => {
        calls.push(id);
        return fetcher(context);
      };
    },
    value(id, value) {
      api.set(id, async () => value);
    },
    fail(id, error) {
      api.set(id, async () => {
        throw error;
      });
    },
    reset() {
      for (const id of Object.keys(fetchers)) {
        delete fetchers[id];
      }
      calls.length = 0;
    },
  };

  for (const id of ids) {
    api.set(id, async () => undefined);
  }
  return api;
}
