/**
 * `POST /api/v1/button` (protocol/SPEC.md → Endpoints, → Buttons).
 *
 * The device's two server-side keys in one round trip:
 *
 * - `next` moves the device to the next layout in its own ordered list, wrapping
 *   at the end. While cycling the move restarts the dwell from the press, so the
 *   chosen layout gets its full time on screen.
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
import { encodeFrame, nextPollSeconds } from './frame';
import { findDeviceById, findDeviceByToken, recordDevicePoll } from '../device/devices';
import { pressNextLayout, toggleDeviceMode } from '../device/playback';
import { bearerToken } from '../device/tokens';
import { frameFor, recordFrameSent } from '../frame/frame-service';
import { firmwareUpdateFor } from '../firmware/firmware';
import { badRequest, readJson, unauthorized } from './responses';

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
  // interval the response tells it to wait. That interval is the same one a
  // `GET /frame` would send, so a press during quiet hours still sleeps until
  // they end rather than waking every minute.
  const nextSeconds = await nextPollSeconds(deps.db, now);
  await recordDevicePoll(deps.db, device.id, now, nextSeconds);

  // Re-read the device: the press changed its layout or mode, and the frame's
  // inputs (its layout and its badge) come from that row.
  const updated = (await findDeviceById(deps.db, device.id)) ?? device;
  const inputs = await deps.frameInputs(updated, now);
  const frame = await frameFor(deps.db, device.id, inputs, now, {
    forceFull: true,
  });

  await recordFrameSent(deps.db, device.id, now);
  const update = firmwareUpdateFor(device.lastStatus?.fw, deps.firmwareRelease);
  return encodeFrame(frame, nextSeconds, update);
}
