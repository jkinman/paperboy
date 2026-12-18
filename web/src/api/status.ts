/**
 * `POST /api/v1/status` (protocol/SPEC.md → Status body).
 *
 * The device's periodic health report: how long its last wake took, how many
 * wakes it has had, its reset reason, Wi-Fi signal, free heap, refresh counts
 * and, when present, battery voltage and its recent log lines. The server
 * authenticates the bearer token, validates the body against the shared
 * `protocol` schema and stores it as the device's last status, which the
 * Devices page then shows. A valid report is `204`; a malformed one is `400`;
 * an unknown token is `401`.
 */

import { statusSchema } from 'protocol';

import { findDeviceByToken, recordDeviceStatus } from '../device/devices';
import { bearerToken } from '../device/tokens';
import type { ApiDeps } from './deps';
import { badRequest, readJson, unauthorized } from './responses';

/** Validates a status report and records it against the reporting device. */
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
