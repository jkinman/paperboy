/**
 * `POST /api/v1/view/button`: a browser view's Next/Mode press (ADR 0013,
 * web/SPEC.md → View links).
 *
 * The handler is deliberately thin: it resolves the runtime's dependencies and
 * hands off to {@link handleViewButton}, which the API test harness runs in
 * process against an in-memory database.
 */

import { handleViewButton } from '../../../../../src/api/view';
import { resolveApiDeps } from '../../../../../src/api/runtime';

export const runtime = 'nodejs';
// The endpoint reads request headers, the body and the database on every call.
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleViewButton(request, await resolveApiDeps(request));
}
