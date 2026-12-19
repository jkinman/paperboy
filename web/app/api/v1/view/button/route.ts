import { handleViewButton } from '../../../../../src/api/view';
import { resolveApiDeps } from '../../../../../src/api/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleViewButton(request, await resolveApiDeps(request));
}
