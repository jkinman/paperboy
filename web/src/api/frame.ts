/**
 * `GET /api/v1/frame` (protocol/SPEC.md → Endpoints).
 *
 * The device's poll. It authenticates the bearer token, renders the device's
 * current layout and returns the packed frame body with the `X-Paperboy-*`
 * headers the device follows.
 *
 * Ticket #4 serves the fixed hello frame as a full `gray2` with a 60-second next
 * poll; caching, ETag/304 (#10) and the refresh planner (#11) build on this same
 * handler. The body is sent raw here: protocol v1's gzip `Content-Encoding` is
 * ticket #10's concern (and Next strips that header from route-handler
 * responses, so it belongs with the frame cache work, not the endpoint).
 */

import { HEADERS, type FrameFormat, type RefreshKind } from 'protocol';

import { findDeviceByToken, recordDevicePoll } from '../device/devices';
import { bearerToken } from '../device/tokens';
import { helloLayout, render } from '../rendering';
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

  await recordDevicePoll(
    deps.db,
    device.id,
    deps.clock.now(),
    NEXT_POLL_SECONDS,
  );

  const frame = await render(helloLayout);
  return encodeFrame(frame.gray2, 'gray2', 'full');
}

/**
 * Wraps a packed frame body in the response the device expects, adding the
 * protocol headers and the body as sent.
 */
export function encodeFrame(
  body: Uint8Array,
  format: FrameFormat,
  refresh: RefreshKind,
  nextSeconds: number = NEXT_POLL_SECONDS,
): Response {
  return new Response(toBody(body), {
    status: 200,
    headers: {
      'content-type': 'application/octet-stream',
      [HEADERS.format]: format,
      [HEADERS.refresh]: refresh,
      [HEADERS.next]: String(nextSeconds),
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
