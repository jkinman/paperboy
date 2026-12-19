import type { ApiDeps } from './deps';
import { applyButtonPress, readButtonKey } from './button-press';
import { encodeFrame, nextPollSeconds } from './frame';
import { findDeviceByToken, recordDevicePoll } from '../device/devices';
import { bearerToken } from '../device/tokens';
import { frameFor, recordFrameSent } from '../frame/frame-service';
import { firmwareUpdateFor } from '../firmware/firmware';
import { badRequest, unauthorized } from './responses';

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

  const key = await readButtonKey(request);
  if (key === null) {
    return badRequest('the body must be {"key":"next"} or {"key":"mode"}');
  }

  const now = deps.clock.now();
  const updated = await applyButtonPress(deps.db, device, key, now);

  const nextSeconds = await nextPollSeconds(deps.db, now);
  await recordDevicePoll(deps.db, device.id, now, nextSeconds);

  const inputs = await deps.frameInputs(updated, now);
  const frame = await frameFor(deps.db, device.id, inputs, now, {
    forceFull: true,
  });

  await recordFrameSent(deps.db, device.id, now);
  const update = firmwareUpdateFor(device.lastStatus?.fw, deps.firmwareRelease);
  return encodeFrame(frame, nextSeconds, update);
}
