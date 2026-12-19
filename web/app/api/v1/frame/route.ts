import { handleFrame } from '../../../../src/api/frame';
import { resolveApiDeps } from '../../../../src/api/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  return handleFrame(request, await resolveApiDeps(request));
}
