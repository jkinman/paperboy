/**
 * The device side of a frame response, for tests (web/SPEC.md, Testing
 * Decisions → Seam 1: the HTTP API).
 *
 * A test acts as a device: it sends a request through the real route handler and
 * gets back what the firmware would see, already made easy to assert on — the
 * status, the `X-Paperboy-*` headers, the body decoded (gzip removed) and, for a
 * frame, the unpacked pixels. The decode uses the same `protocol` codec the
 * device uses, so a drifting codec can't pass silently.
 */

import { gunzipSync } from 'node:zlib';

import {
  frameFormatSchema,
  HEADERS,
  refreshKindSchema,
  resolveWindow,
  unpackBw1,
  unpackGray2,
  type FrameFormat,
  type FrameWindow,
  type RefreshKind,
} from 'protocol';

/** What a device observes from a frame poll, decoded. */
export interface DeviceFrame {
  /** The HTTP status: `200` with a frame, or `401`/`304` with none. */
  readonly status: number;
  readonly headers: Headers;
  /** The bytes as sent, before any `Content-Encoding`. */
  readonly rawBody: Uint8Array;
  /** The bytes after decoding (gzip removed): what the panel would receive. */
  readonly body: Uint8Array;
  readonly format?: FrameFormat;
  readonly refresh?: RefreshKind;
  /** Seconds until the next poll, from `X-Paperboy-Next`. */
  readonly next?: number;
  /** The refresh window for a partial frame. */
  readonly window?: FrameWindow;
  readonly etag?: string | null;
  /** Unpacked 4-gray levels (0..3), when the format is `gray2`. */
  readonly gray2?: Uint8Array;
  /** Unpacked 1-bit pixels (0 or 1), when the format is `bw1`. */
  readonly bw1?: Uint8Array;
}

/** Decodes a frame response into the shape a test asserts on. */
export async function decodeFrameResponse(
  response: Response,
): Promise<DeviceFrame> {
  const rawBody = new Uint8Array(await response.arrayBuffer());
  const body = isGzipped(response)
    ? new Uint8Array(gunzipSync(rawBody))
    : rawBody;

  const format = parseFormat(response.headers.get(HEADERS.format));
  const refresh = parseRefresh(response.headers.get(HEADERS.refresh));
  const next = parseNext(response.headers.get(HEADERS.next));
  const window = parseWindow(response.headers.get(HEADERS.window));

  const frame: DeviceFrame = {
    status: response.status,
    headers: response.headers,
    rawBody,
    body,
    format,
    refresh,
    next,
    window,
    etag: response.headers.get('etag'),
  };

  if (response.status === 200 && format === 'gray2') {
    return { ...frame, gray2: unpackGray2(body) };
  }
  if (response.status === 200 && format === 'bw1') {
    return { ...frame, bw1: unpackBw1(body, resolveWindow(window)) };
  }
  return frame;
}

function isGzipped(response: Response): boolean {
  return (
    response.headers.get('content-encoding')?.toLowerCase() === 'gzip'
  );
}

function parseFormat(value: string | null): FrameFormat | undefined {
  const parsed = frameFormatSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function parseRefresh(value: string | null): RefreshKind | undefined {
  const parsed = refreshKindSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

function parseNext(value: string | null): number | undefined {
  if (value === null) {
    return undefined;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseWindow(value: string | null): FrameWindow | undefined {
  if (value === null) {
    return undefined;
  }
  const parts = value.split(',').map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
    return undefined;
  }
  const [x, y, w, h] = parts;
  return { x, y, w, h };
}
