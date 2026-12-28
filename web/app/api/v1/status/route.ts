import { handleStatus } from '../../../../src/api/status';
import { resolveApiDeps } from '../../../../src/api/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleStatus(request, await resolveApiDeps(request));
}
