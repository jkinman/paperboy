import { findReporterByToken, recordIngestPush } from '../ingest';
import { bearerToken } from '../device/tokens';
import type { ApiDeps } from './deps';
import { badRequest, json, readJson, unauthorized } from './responses';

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

function notFound(reason: string): Response {
  return json(404, { error: 'not_found', reason });
}
