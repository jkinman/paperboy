/**
 * `GET /api/cron/sources`: the per-minute source cron (web/SPEC.md → Pipeline).
 *
 * Deliberately thin: resolve the runtime's dependencies and hand off to
 * {@link handleCron}, which the API test harness runs in process.
 */

import { handleCron } from '../../../../src/api/cron';
import { resolveApiDeps } from '../../../../src/api/runtime';

export const runtime = 'nodejs';
// The route reads a header and the database on every call.
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  return handleCron(request, await resolveApiDeps(request));
}
