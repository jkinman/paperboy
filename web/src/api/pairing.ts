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

/** The parsed JSON body, or undefined when the request has no valid JSON. */
async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function badRequest(reason: string): Response {
  return json(400, { error: 'invalid_request', reason });
}
