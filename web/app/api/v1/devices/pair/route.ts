import { handlePairRequest } from '../../../../../src/api/pairing';
import { resolveApiDeps } from '../../../../../src/api/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handlePairRequest(request, await resolveApiDeps(request));
}
