/**
 * `POST /api/v1/button` (protocol/SPEC.md → Endpoints, → Buttons).
 *
 * The device's two server-side keys in one round trip:
 *
 * - `next` moves the device to the next layout in its rotation, wrapping at the
 *   end. While cycling the move restarts the dwell from the press, so the chosen
 *   layout gets its full time on screen.
 * - `mode` toggles the device between cycling and pinned. Pinning freezes the
 *   layout it is showing; starting to cycle begins a fresh dwell on it.
 *
 * The response is a frame — the same headers, body and `ETag` as `GET /frame` —
 * drawn with the device's new state, so the badge (↻ or 📌) reflects the toggle
 * and a press shows its result without a second poll. A button press always
 * forces a `full` gray frame (the refresh planner's rule), so the change is
 * crisp.
 */

import { buttonRequestSchema } from 'protocol';

import type { ApiDeps } from './deps';
import { encodeFrame, NEXT_POLL_SECONDS } from './frame';
import { findDeviceById, findDeviceByToken, recordDevicePoll } from '../device/devices';
import { pressNextLayout, toggleDeviceMode } from '../device/rotation';
import { bearerToken } from '../device/tokens';
import { frameFor, recordFrameSent } from '../frame/frame-service';
import { firmwareUpdateFor } from '../firmware/firmware';

/** Authenticates the press, applies it, and returns the device's new frame. */
export async function handleButton(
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
  const parsed = buttonRequestSchema.safeParse(body);
  if (!parsed.success) {
    return badRequest('the body must be {"key":"next"} or {"key":"mode"}');
  }

  const now = deps.clock.now();
  if (parsed.data.key === 'next') {
    await pressNextLayout(deps.db, device, now);
  } else {
    await toggleDeviceMode(deps.db, device, now);
  }

  // A press is a poll: it keeps the device's last-seen fresh and records the
  // interval the response tells it to wait.
  await recordDevicePoll(deps.db, device.id, now, NEXT_POLL_SECONDS);

  // Re-read the device: the press changed its layout or mode, and the frame's
  // inputs (its layout and its badge) come from that row.
  const updated = (await findDeviceById(deps.db, device.id)) ?? device;
  const inputs = await deps.frameInputs(updated, now);
  const frame = await frameFor(deps.db, device.id, inputs, now, {
    forceFull: true,
  });

  await recordFrameSent(deps.db, device.id, now);
  const update = firmwareUpdateFor(device.lastStatus?.fw, deps.firmwareRelease);
  return encodeFrame(frame, NEXT_POLL_SECONDS, update);
}

/** The request body as JSON, or `null` when it is missing or malformed. */
async function readJson(request: Request): Promise<unknown> {
  try {
    return (await request.json()) as unknown;
  } catch {
    return null;
  }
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

function badRequest(reason: string): Response {
  return new Response(JSON.stringify({ error: 'invalid_request', reason }), {
    status: 400,
    headers: { 'content-type': 'application/json' },
  });
}
