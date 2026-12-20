import { HEADERS } from 'protocol';

import { findDeviceByToken } from '../device/devices';
import { bearerToken } from '../device/tokens';
import { firmwareUpdateFor } from '../firmware/firmware';
import type { ApiDeps } from './deps';
import { unauthorized } from './responses';

export async function handleFirmware(
  request: Request,
  deps: ApiDeps,
): Promise<Response> {
  const token = bearerToken(request.headers.get('authorization'));
  if (token === null) {
    return unauthorized('missing bearer token');
  }

  if ((await findDeviceByToken(deps.db, token)) === null) {
    return unauthorized('unknown device token');
  }

  const current = new URL(request.url).searchParams.get('v');
  const update = firmwareUpdateFor(current, deps.firmwareRelease);
  if (update === null) {
    return new Response(null, { status: 204 });
  }

  return new Response(null, {
    status: 302,
    headers: {
      location: update.url,
      [HEADERS.sha256]: update.sha256,
    },
  });
}
