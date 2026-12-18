/**
 * The dependencies every API route runs with (web/SPEC.md → Modules).
 *
 * Routes take the database, the clock and the source fetchers from here rather
 * than reaching for globals, which is what makes them testable in process: a
 * test attaches its own `ApiDeps` to a `Request` (see {@link injectApiDeps}) and
 * the very same handler runs against an in-memory database and a fake clock.
 */

import type { Db } from '../db/client';
import type { Clock } from '../time/clock';

/** What a source fetcher is given when it runs. */
export interface SourceFetchContext {
  readonly signal?: AbortSignal;
}

/** One source's fetcher: returns its value or throws. Never called by widgets. */
export type SourceFetcher = (context: SourceFetchContext) => Promise<unknown>;

/** The source fetchers the server can use, keyed by source id. */
export type SourceFetchers = Readonly<Record<string, SourceFetcher>>;

/** Everything a route handler needs, injected so tests can replace it. */
export interface ApiDeps {
  readonly db: Db;
  readonly clock: Clock;
  readonly fetchers: SourceFetchers;
}
