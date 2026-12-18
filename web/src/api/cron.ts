/**
 * `GET /api/cron/sources`: the per-minute source refresh (web/SPEC.md →
 * Pipeline → Cron; user story 41).
 *
 * Vercel Cron calls this route every minute, signing the call with a shared
 * secret in the `Authorization` header (`Bearer $CRON_SECRET`). Anyone else must
 * not be able to trigger a refresh, so the secret is checked before any work and
 * the route **fails closed**: with no secret configured it refuses everyone.
 *
 * The handler is thin so the route file stays a one-liner and tests can run it
 * in process against an in-memory database and fake fetchers.
 */

import { timingSafeEqual } from 'node:crypto';

import type { SourceRunResult } from '../sources/refresh';
import { refreshDueSources } from '../sources/refresh';
import type { ApiDeps } from './deps';
import { json } from './responses';

/** The cron run's JSON body, so the scheduler can see what each source did. */
export interface CronRunResponse {
  readonly results: readonly SourceRunResult[];
}

/** Whether a request's `Authorization` header carries the cron secret. */
export function cronAuthorized(
  header: string | null,
  secret: string | undefined,
): boolean {
  // No secret configured means no caller is trusted, never all of them.
  if (secret === undefined || secret === '') {
    return false;
  }
  if (header === null || !header.startsWith('Bearer ')) {
    return false;
  }
  return secretsMatch(header.slice('Bearer '.length), secret);
}

/** Runs the refresh behind the secret check, and reports each source's outcome. */
export async function handleCron(
  request: Request,
  deps: ApiDeps,
): Promise<Response> {
  if (!cronAuthorized(request.headers.get('authorization'), deps.cronSecret)) {
    // The cron secret is not a bearer challenge, so this is a bare 401 body.
    return json(401, { error: 'unauthorized' });
  }

  const results = await refreshDueSources({
    db: deps.db,
    now: deps.clock.now(),
    sources: deps.sources,
    fetchers: deps.fetchers,
  });
  const body: CronRunResponse = { results };
  return Response.json(body);
}

/** Compares two secrets without leaking where they first differ. */
function secretsMatch(given: string, expected: string): boolean {
  const givenBytes = Buffer.from(given);
  const expectedBytes = Buffer.from(expected);
  if (givenBytes.length !== expectedBytes.length) {
    return false;
  }
  return timingSafeEqual(givenBytes, expectedBytes);
}
