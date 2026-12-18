/**
 * `POST /api/v1/devices/pair`: the device's pairing request (protocol/SPEC.md).
 *
 * Like the frame handler, this is deliberately thin: it resolves the runtime's
 * dependencies and hands off to {@link handlePairRequest}, which the API test
 * harness runs in process against an in-memory database and a fake clock.
 */

import { handlePairRequest } from '../../../../../src/api/pairing';
import { resolveApiDeps } from '../../../../../src/api/runtime';

export const runtime = 'nodejs';
// The endpoint reads the request body and the database on every call.
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handlePairRequest(request, await resolveApiDeps(request));
}
