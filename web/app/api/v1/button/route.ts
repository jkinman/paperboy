import { handleButton } from '../../../../src/api/button';
import { resolveApiDeps } from '../../../../src/api/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleButton(request, await resolveApiDeps(request));
}
