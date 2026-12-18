/**
 * `POST /api/v1/ingest/:source`: a reporter's push (web/SPEC.md → Ingest API).
 *
 * Like the other API routes, this is deliberately thin: it reads the source out
 * of the path, resolves the runtime's dependencies and hands off to
 * {@link handleIngest}, which the API test harness runs in process against an
 * in-memory database and a fake clock.
 */

import { handleIngest } from '../../../../../src/api/ingest';
import { resolveApiDeps } from '../../../../../src/api/runtime';

export const runtime = 'nodejs';
// The endpoint reads the request body and the database on every call.
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ source: string }> },
): Promise<Response> {
  const { source } = await context.params;
  return handleIngest(request, source, await resolveApiDeps(request));
}
