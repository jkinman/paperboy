/**
 * `GET /api/v1/view/frame`: a browser view's read-only frame poll (ADR 0013,
 * web/SPEC.md → View links).
 *
 * The handler is deliberately thin: it resolves the runtime's dependencies and
 * hands off to {@link handleViewFrame}, which the API test harness runs in
 * process against an in-memory database.
 */

import { handleViewFrame } from '../../../../../src/api/view';
import { resolveApiDeps } from '../../../../../src/api/runtime';

export const runtime = 'nodejs';
// The endpoint reads request headers and the database on every call.
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  return handleViewFrame(request, await resolveApiDeps(request));
}
