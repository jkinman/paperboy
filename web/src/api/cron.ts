import { timingSafeEqual } from 'node:crypto';

import type { SourceRunResult } from '../sources/refresh';
import { refreshDueSources } from '../sources/refresh';
import type { ApiDeps } from './deps';
import { json } from './responses';

export interface CronRunResponse {
  readonly results: readonly SourceRunResult[];
}

export function cronAuthorized(
  header: string | null,
  secret: string | undefined,
): boolean {
  if (secret === undefined || secret === '') {
    return false;
  }
  if (header === null || !header.startsWith('Bearer ')) {
    return false;
  }
  return secretsMatch(header.slice('Bearer '.length), secret);
}

export async function handleCron(
  request: Request,
  deps: ApiDeps,
): Promise<Response> {
  if (!cronAuthorized(request.headers.get('authorization'), deps.cronSecret)) {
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

function secretsMatch(given: string, expected: string): boolean {
  const givenBytes = Buffer.from(given);
  const expectedBytes = Buffer.from(expected);
  if (givenBytes.length !== expectedBytes.length) {
    return false;
  }
  return timingSafeEqual(givenBytes, expectedBytes);
}
