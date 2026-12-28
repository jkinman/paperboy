import { HEADERS } from 'protocol';

import type { Db } from '../db/client';
import {
  frameFor,
  ifNoneMatchSatisfied,
  lastFrame,
  recordFrameSent,
  type Frame,
} from '../frame/frame-service';
import {
  clearForceFull,
  findDeviceByToken,
  recordDevicePoll,
} from '../device/devices';
import { bearerToken } from '../device/tokens';
import { firmwareUpdateFor, type FirmwareRelease } from '../firmware/firmware';
import { quietHoursNextPollSeconds } from '../quiet-hours';
import type { ApiDeps } from './deps';
import { unauthorized } from './responses';

export const NEXT_POLL_SECONDS = 60;

export async function nextPollSeconds(db: Db, now: Date): Promise<number> {
  return (await quietHoursNextPollSeconds(db, now)) ?? NEXT_POLL_SECONDS;
}

export async function handleFrame(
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

  const now = deps.clock.now();
  const quietSeconds = await quietHoursNextPollSeconds(deps.db, now);
  const nextSeconds = quietSeconds ?? NEXT_POLL_SECONDS;
  await recordDevicePoll(deps.db, device.id, now, nextSeconds);

  const update = firmwareUpdateFor(device.lastStatus?.fw, deps.firmwareRelease);

  if (quietSeconds !== null) {
    const previous = await lastFrame(deps.db, device.id);
    if (previous !== null) {
      return notModified(previous.etag, nextSeconds, update);
    }
  }

  const deviceRequestedFull =
    new URL(request.url).searchParams.get('full') === '1';
  const forceFull = device.forceFull || deviceRequestedFull;

  const inputs = await deps.frameInputs(device, now);
  const frame = await frameFor(deps.db, device.id, inputs, now, { forceFull });

  if (
    !forceFull &&
    ifNoneMatchSatisfied(request.headers.get('if-none-match'), frame.etag)
  ) {
    return notModified(frame.etag, nextSeconds, update);
  }

  await recordFrameSent(deps.db, device.id, now);
  if (device.forceFull) {
    await clearForceFull(deps.db, device.id);
  }
  return encodeFrame(frame, nextSeconds, update);
}

export function encodeFrame(
  frame: Frame,
  nextSeconds: number = NEXT_POLL_SECONDS,
  update: FirmwareRelease | null = null,
): Response {
  const headers: Record<string, string> = {
    'content-type': 'application/octet-stream',
    [HEADERS.format]: frame.format,
    [HEADERS.refresh]: frame.refresh,
    [HEADERS.next]: String(nextSeconds),
    etag: frame.etag,
    ...firmwareHeader(update),
  };
  if (frame.window !== undefined) {
    const { x, y, w, h } = frame.window;
    headers[HEADERS.window] = `${x},${y},${w},${h}`;
  }
  return new Response(toBody(frame.body), { status: 200, headers });
}

export function notModified(
  etag: string,
  nextSeconds: number = NEXT_POLL_SECONDS,
  update: FirmwareRelease | null = null,
): Response {
  return new Response(null, {
    status: 304,
    headers: {
      etag,
      [HEADERS.next]: String(nextSeconds),
      ...firmwareHeader(update),
    },
  });
}

function firmwareHeader(
  update: FirmwareRelease | null,
): Record<string, string> {
  return update === null ? {} : { [HEADERS.fw]: update.version };
}

function toBody(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}
