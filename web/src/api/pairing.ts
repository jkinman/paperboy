/**
 * `POST /api/v1/devices/pair` (protocol/SPEC.md → Endpoints).
 *
 * The device's only unauthenticated call. It validates the body against the
 * shared `protocol` schema and hands off to the pairing service, mapping the
 * service's two outcomes onto the two responses the firmware understands:
 * `202 {pairingCode, expiresS}` while the owner has still to claim the code,
 * and `200 {deviceId, token}` on the post after the claim.
 */

import { pairRequestSchema } from 'protocol';

import { resolvePairRequest } from '../device/pairing';
import type { ApiDeps } from './deps';
import { badRequest, json, readJson } from './responses';

/** Resolves a pairing post into the response the device expects. */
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
