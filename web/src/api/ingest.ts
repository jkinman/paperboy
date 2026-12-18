/**
 * `POST /api/v1/ingest/:source` (web/SPEC.md → APIs → Ingest API; user stories
 * 58–62).
 *
 * A reporter on one of the owner's machines pushes locally-only data (Claude
 * Code plan limits) with its bearer token. The handler authenticates the token
 * against the hashed reporter tokens, looks the source up in the registry, and
 * validates the body against **that source's** zod schema before recording it —
 * so a bug in a reporter surfaces as a clear `400` rather than bad stored data.
 *
 * A valid push is `202 Accepted`: it is stored now and shows up on the device's
 * next poll. A missing or unknown token is `401`; a body the source rejects is
 * `400`; a source the server does not know is `404`. Authentication happens
 * before the source lookup, so an unauthenticated caller learns nothing about
 * which sources exist.
 */

import { findReporterByToken, recordIngestPush } from '../ingest';
import { bearerToken } from '../device/tokens';
import type { ApiDeps } from './deps';

/** Authenticates a reporter push, validates it and records it. */
export async function handleIngest(
  request: Request,
  sourceId: string,
  deps: ApiDeps,
): Promise<Response> {
  const token = bearerToken(request.headers.get('authorization'));
  if (token === null) {
    return unauthorized('missing bearer token');
  }

  const reporter = await findReporterByToken(deps.db, token);
  if (reporter === null) {
    return unauthorized('unknown reporter token');
  }

  const definition = deps.sources.get(sourceId);
  if (definition === undefined || definition.ingest === undefined) {
    return notFound('unknown ingest source');
  }

  const body = await readJson(request);
  if (body === undefined) {
    return badRequest('body must be JSON');
  }

  const parsed = definition.ingest.schema.safeParse(body);
  if (!parsed.success) {
    return badRequest('body must match the source shape');
  }

  await recordIngestPush({
    db: deps.db,
    definition,
    reporter,
    body: parsed.data,
    now: deps.clock.now(),
  });
  return new Response(null, { status: 202 });
}

/** The parsed JSON body, or undefined when the request has no valid JSON. */
async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

function badRequest(reason: string): Response {
  return json(400, { error: 'invalid_request', reason });
}

function unauthorized(reason: string): Response {
  return new Response(JSON.stringify({ error: 'unauthorized', reason }), {
    status: 401,
    headers: {
      'content-type': 'application/json',
      'www-authenticate': 'Bearer',
    },
  });
}

function notFound(reason: string): Response {
  return json(404, { error: 'not_found', reason });
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
