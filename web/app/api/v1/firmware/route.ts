import { handleFirmware } from '../../../../src/api/firmware';
import { resolveApiDeps } from '../../../../src/api/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  return handleFirmware(request, await resolveApiDeps(request));
}
