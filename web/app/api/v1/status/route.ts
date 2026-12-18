/**
 * `POST /api/v1/status`: the device's health report (protocol/SPEC.md).
 *
 * Like the other device routes, this is deliberately thin: it resolves the
 * runtime's dependencies and hands off to {@link handleStatus}, which the API
 * test harness runs in process against an in-memory database and a fake clock.
 */

import { handleStatus } from '../../../../src/api/status';
import { resolveApiDeps } from '../../../../src/api/runtime';

export const runtime = 'nodejs';
// The endpoint reads the request body and the database on every call.
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleStatus(request, await resolveApiDeps(request));
}
