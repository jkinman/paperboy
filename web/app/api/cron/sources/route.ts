import { handleCron } from '../../../../src/api/cron';
import { resolveApiDeps } from '../../../../src/api/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  return handleCron(request, await resolveApiDeps(request));
}
