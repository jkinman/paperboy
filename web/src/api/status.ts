import { statusSchema } from 'protocol';

import { findDeviceByToken, recordDeviceStatus } from '../device/devices';
import { bearerToken } from '../device/tokens';
import type { ApiDeps } from './deps';
import { badRequest, readJson, unauthorized } from './responses';

export async function handleStatus(
  request: Request,
  deps: ApiDeps,
): Promise<Response> {
  const token = bearerToken(request.headers.get('authorization'));
  if (token === null) {
    return unauthorized('missing bearer token');
  }

  const device = await findDeviceByToken(deps.db, token);
  if (device === null) {
    return unauthorized('unknown device token');
  }

  const body = await readJson(request);
  if (body === undefined) {
    return badRequest('body must be JSON');
  }

  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest('body must match the status shape');
  }

  await recordDeviceStatus(deps.db, device.id, parsed.data, deps.clock.now());
  return new Response(null, { status: 204 });
}
