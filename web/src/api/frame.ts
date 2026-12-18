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
 * `ETag`. A force-full request from the dashboard (#14) makes the next poll a
 * full `gray2` frame even when nothing changed, and is consumed by it. Ticket
 * #11 layers the refresh planner on top of this same handler.
 *
 * The body is sent raw, without protocol v1's optional `Content-Encoding:
 * gzip`. Next.js 16.4.5+ drops `Content-Encoding` from every Route Handler
 * response (`server/send-response.ts` FORBIDDEN_HEADERS) but still sends the
 * body as given, so a self-gzipped frame would reach the device undecodable.
 * Restore gzip once the framework passes the header through (follow-up issue).
 */

import { HEADERS } from 'protocol';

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
import type { ApiDeps } from './deps';

/** Seconds until the device's next poll, in normal operation (protocol v1). */
export const NEXT_POLL_SECONDS = 60;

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
  await recordDevicePoll(deps.db, device.id, now, NEXT_POLL_SECONDS);

  // A pending force-full request (#14) makes this poll a full `gray2` frame
  // even if nothing changed, and is consumed by it.
  const forced = device.forceFull;
  let inputs = await deps.frameInputs(device, now);
  if (forced) {
    inputs = { ...inputs, format: 'gray2' };
  }
  const frame = await frameFor(deps.db, device.id, inputs, now);

  if (
    !forced &&
    ifNoneMatchSatisfied(request.headers.get('if-none-match'), frame.etag)
  ) {
    // Nothing changed: no body, no rendering, and the device keeps its frame.
    return notModified(frame.etag);
  }

  await recordFrameSent(deps.db, device.id, now);
  if (forced) {
    await clearForceFull(deps.db, device.id);
  }
  return encodeFrame(frame);
}

/**
 * Wraps a frame in the response the device expects: the protocol headers, the
 * `ETag`, and the raw packed body.
 */
export function encodeFrame(
  frame: Frame,
  nextSeconds: number = NEXT_POLL_SECONDS,
): Response {
  const headers: Record<string, string> = {
    'content-type': 'application/octet-stream',
    [HEADERS.format]: frame.format,
    [HEADERS.refresh]: frame.refresh,
    [HEADERS.next]: String(nextSeconds),
    etag: frame.etag,
  };
  return new Response(toBody(frame.body), { status: 200, headers });
}

/** The `304` a poll gets when its `If-None-Match` matches the cached frame. */
function notModified(etag: string): Response {
  return new Response(null, {
    status: 304,
    headers: {
      etag,
      [HEADERS.next]: String(NEXT_POLL_SECONDS),
    },
  });
}

/** Copies bytes into a fresh `ArrayBuffer`, the body type `Response` accepts. */
function toBody(bytes: Uint8Array): ArrayBuffer {
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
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
