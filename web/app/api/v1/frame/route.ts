/**
 * `GET /api/v1/frame`: the device's frame poll (protocol/SPEC.md).
 *
 * The handler is deliberately thin: it resolves the runtime's dependencies and
 * hands off to {@link handleFrame}, which the API test harness runs in process
 * against an in-memory database.
 */

import { handleFrame } from '../../../../src/api/frame';
import { resolveApiDeps } from '../../../../src/api/runtime';

export const runtime = 'nodejs';
// The endpoint reads request headers and the database on every call.
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  return handleFrame(request, await resolveApiDeps(request));
}
