/**
 * `GET /api/v1/firmware`: the device's update check (protocol/SPEC.md).
 *
 * Like the other device routes, this is deliberately thin: it resolves the
 * runtime's dependencies and hands off to {@link handleFirmware}, which the API
 * test harness runs in process.
 */

import { handleFirmware } from '../../../../src/api/firmware';
import { resolveApiDeps } from '../../../../src/api/runtime';

export const runtime = 'nodejs';
// The endpoint reads the query and the database on every call.
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  return handleFirmware(request, await resolveApiDeps(request));
}
