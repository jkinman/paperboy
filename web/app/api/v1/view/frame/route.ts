import { handleViewFrame } from '../../../../../src/api/view';
import { resolveApiDeps } from '../../../../../src/api/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  return handleViewFrame(request, await resolveApiDeps(request));
}
