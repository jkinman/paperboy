/**
 * `POST /api/v1/button`: the device's next/mode press (protocol/SPEC.md).
 *
 * The handler is deliberately thin: it resolves the runtime's dependencies and
 * hands off to {@link handleButton}, which the API test harness runs in process
 * against an in-memory database.
 */

import { handleButton } from '../../../../src/api/button';
import { resolveApiDeps } from '../../../../src/api/runtime';

export const runtime = 'nodejs';
// The endpoint reads request headers, the body and the database on every call.
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleButton(request, await resolveApiDeps(request));
}
