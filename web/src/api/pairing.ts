import { pairRequestSchema } from 'protocol';

import { resolvePairRequest } from '../device/pairing';
import type { ApiDeps } from './deps';
import { badRequest, json, readJson } from './responses';

export async function handlePairRequest(
  request: Request,
  deps: ApiDeps,
): Promise<Response> {
  const body = await readJson(request);
  if (body === undefined) {
    return badRequest('body must be JSON');
  }

  const parsed = pairRequestSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest('body must be {hwId, fw, panel}');
  }

  const resolution = await resolvePairRequest(
    deps.db,
    parsed.data,
    deps.clock.now(),
  );

  if (resolution.status === 'paired') {
    return json(200, {
      deviceId: resolution.deviceId,
      token: resolution.token,
    });
  }

  return json(202, {
    pairingCode: resolution.pairingCode,
    expiresS: resolution.expiresS,
  });
}
