import { handleIngest } from '../../../../../src/api/ingest';
import { resolveApiDeps } from '../../../../../src/api/runtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  request: Request,
  context: { params: Promise<{ source: string }> },
): Promise<Response> {
  const { source } = await context.params;
  return handleIngest(request, source, await resolveApiDeps(request));
}
