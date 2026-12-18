/**
 * `GET /api/v1/firmware?v=<current>` (protocol/SPEC.md → Endpoints).
 *
 * The device's update check, made after a frame told it (`X-Paperboy-Fw`) that a
 * newer version exists. The server authenticates the bearer token, compares the
 * version the device reports in `?v=` with the release it has registered, and —
 * when the release is newer — answers `302` to the image URL with its SHA-256 in
 * `X-Paperboy-Sha256`, which the device verifies after downloading. Otherwise
 * there is nothing to install: `204`.
 *
 * Per-device firmware channels are a follow-up; for v1 every device is treated
 * as on the stable channel.
 */

import { HEADERS } from 'protocol';

import { findDeviceByToken } from '../device/devices';
import { bearerToken } from '../device/tokens';
import { firmwareUpdateFor } from '../firmware/firmware';
import type { ApiDeps } from './deps';

/** Authenticates the check and returns the update, or `204` when there is none. */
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

function unauthorized(reason: string): Response {
  return new Response(JSON.stringify({ error: 'unauthorized', reason }), {
    status: 401,
    headers: {
      'content-type': 'application/json',
      'www-authenticate': 'Bearer',
    },
  });
}
