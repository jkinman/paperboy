/**
 * `GET /api/v1/frame` (protocol/SPEC.md → Endpoints).
 *
 * The device's poll. It authenticates the bearer token, resolves the device's
 * current frame inputs, and asks the frame service for the frame the device
 * should draw. When the inputs are unchanged the service hands back the cached
 * frame: a poll carrying `If-None-Match: <etag>` is then a bare `304`, so idle
 * polling costs the server no rendering.
 *
 * A served frame carries the `X-Paperboy-*` headers the device follows and its
 * `ETag`. The refresh planner (#11) picks the kind, format and window by
 * diffing against the device's last frame; `?full=1` always asks for `full`, and
 * a pending force-full request from the dashboard (#14) does the same until the
 * poll that consumes it.
 *
 * The body is sent raw, without protocol v1's optional `Content-Encoding:
 * gzip`. Next.js 16.4.5+ drops `Content-Encoding` from every Route Handler
 * response (`server/send-response.ts` FORBIDDEN_HEADERS) but still sends the
 * body as given, so a self-gzipped frame would reach the device undecodable.
 * Restore gzip once the framework passes the header through (follow-up issue).
 */

import { HEADERS } from 'protocol';

import type { Db } from '../db/client';
import {
  frameFor,
  ifNoneMatchSatisfied,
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

/** Seconds until the device's next poll, in normal operation (protocol v1). */
export const NEXT_POLL_SECONDS = 60;

/**
 * The `X-Paperboy-Next` the server sends the device now: the usual minute, or —
 * while quiet hours are open — the seconds until they end, so the device sleeps
 * through the night (protocol/SPEC.md → Quiet hours). Every response that tells
 * a device when to wake uses this one function, so a poll and a button press
 * never disagree.
 */
export async function nextPollSeconds(db: Db, now: Date): Promise<number> {
  return (await quietHoursNextPollSeconds(db, now)) ?? NEXT_POLL_SECONDS;
}

/** Authenticates the poll and returns the frame the device should draw. */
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
  // During quiet hours the device sleeps until they end, not the usual minute;
  // the interval sent is also what offline marking counts three of, so a
  // quiet-hours sleep is not read as a dead unit (protocol/SPEC.md → Quiet
  // hours).
  const nextSeconds = await nextPollSeconds(deps.db, now);
  await recordDevicePoll(deps.db, device.id, now, nextSeconds);

  // The version this device reported (protocol/SPEC.md → Status body), offered
  // an update when the registered release is newer. Sent on the poll and on its
  // `304`, so a device whose frame is idle still learns it has an update.
  const update = firmwareUpdateFor(device.lastStatus?.fw, deps.firmwareRelease);

  // A full gray frame is forced either by the device — `GET /frame?full=1`, when
  // it is enforcing its own panel-health rule (protocol/SPEC.md) — or by the
  // owner's pending dashboard request (#14). The planner turns either into a
  // `full` plan, so neither is a parallel code path.
  const deviceRequestedFull =
    new URL(request.url).searchParams.get('full') === '1';
  const forceFull = device.forceFull || deviceRequestedFull;

  const inputs = await deps.frameInputs(device, now);
  const frame = await frameFor(deps.db, device.id, inputs, now, { forceFull });

  if (
    !forceFull &&
    ifNoneMatchSatisfied(request.headers.get('if-none-match'), frame.etag)
  ) {
    // Nothing changed: no body, no rendering, and the device keeps its frame.
    return notModified(frame.etag, nextSeconds, update);
  }

  await recordFrameSent(deps.db, device.id, now);
  // The owner's force-full request is one-shot: the poll that answered it with a
  // full frame consumed it, so the next poll plans normally.
  if (device.forceFull) {
    await clearForceFull(deps.db, device.id);
  }
  return encodeFrame(frame, nextSeconds, update);
}

/**
 * Wraps a frame in the response the device expects: the protocol headers, the
 * `ETag`, and the raw packed body.
 */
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

/**
 * The `304` a poll gets when its `If-None-Match` matches the current frame's
 * `ETag`. Exported so the read-only view poll ({@link ./view}) answers with the
 * same headers instead of a second definition.
 */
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

/** `X-Paperboy-Fw` for a newer release, or no header when there is none. */
function firmwareHeader(
  update: FirmwareRelease | null,
): Record<string, string> {
  return update === null ? {} : { [HEADERS.fw]: update.version };
}

/** Copies bytes into a fresh `ArrayBuffer`, the body type `Response` accepts. */
function toBody(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}
