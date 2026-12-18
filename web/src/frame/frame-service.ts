/**
 * The frame service (web/SPEC.md → Modules → Frame service).
 *
 * It ties the renderer to the device's poll: a frame is a pure function of its
 * **inputs** — the layout, the widget data, the badge, the attention state and
 * the format — so the server hashes those inputs, treats the hash as the
 * `ETag`, and caches one rendered frame per device under it. A poll whose
 * inputs hash to the cached `ETag` needs no rendering at all: the frame is
 * returned from the cache (or refused with `304`).
 *
 * Inputs changing (a source update, a badge toggle, a layout switch) change the
 * hash, which *is* the stale marker: the next poll renders again and gets a new
 * `ETag`. The last frame per device is kept for later diffing (the refresh
 * planner) and the dashboard thumbnail.
 *
 * Rendering is the only thing that writes `renderedAt`, so it is observable
 * that a `304` did no work; the clock is injected, so it stays deterministic.
 */

import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';

import { eq } from 'drizzle-orm';
import type { FrameFormat, RefreshKind } from 'protocol';

import type { Db } from '../db/client';
import { frames } from '../db/schema';
import { helloLayout, render, type Layout, type WidgetData } from '../rendering';

/** Everything a frame is a function of. A change in any of these is a new frame. */
export interface FrameInputs {
  /** The device's active layout (web/SPEC.md → Layout). */
  readonly layout: Layout;
  /** The data the layout's widgets render from; widgets never fetch. */
  readonly data: WidgetData;
  /** Whether the cycling/pinned badge is drawn (#29). */
  readonly badge: boolean;
  /** Whether an agent attention request is shown (#83). */
  readonly attention: boolean;
  /** The body format the device asked for. */
  readonly format: FrameFormat;
}

/** A frame as the service caches and serves it. */
export interface Frame {
  /** The quoted `ETag`: the hash of the inputs. */
  readonly etag: string;
  readonly format: FrameFormat;
  readonly refresh: RefreshKind;
  /** The decoded, packed frame body (96,000 bytes for a full `gray2`). */
  readonly body: Uint8Array;
  /** The quantised frame as a PNG, for the dashboard thumbnail. */
  readonly png: Uint8Array;
  /** When it was rendered; unchanged when a poll is served from cache. */
  readonly renderedAt: Date;
}

/** An encoded response body: gzip when that made it smaller, else raw. */
export interface EncodedBody {
  readonly body: Uint8Array;
  readonly contentEncoding: 'gzip' | null;
}

/**
 * The frame inputs until layouts, sources, the badge and attention requests
 * land: the hello layout over no data, no overlays, as a full `gray2`. Later
 * tickets replace this with the real provider (see {@link FrameInputsProvider}).
 */
export function defaultFrameInputs(): FrameInputs {
  return {
    layout: helloLayout,
    data: {},
    badge: false,
    attention: false,
    format: 'gray2',
  };
}

/**
 * The frame for a device's current inputs: returned from the device's cache
 * when the inputs are unchanged, otherwise rendered and cached. Never renders
 * when the hash matches (web/SPEC.md → Pipeline: "otherwise return 304").
 */
export async function frameFor(
  db: Db,
  deviceId: string,
  inputs: FrameInputs,
  now: Date,
): Promise<Frame> {
  const etag = frameEtag(inputs);

  const cached = await lastFrame(db, deviceId);
  if (cached !== null && cached.etag === etag) {
    return cached;
  }

  const rendered = await render(inputs.layout, inputs.data);
  const frame: Frame = {
    etag,
    format: inputs.format,
    // The refresh planner (#11) chooses fast and partial; this is always full.
    refresh: 'full',
    body: inputs.format === 'bw1' ? rendered.bw1 : rendered.gray2,
    png: rendered.png,
    renderedAt: now,
  };
  await storeFrame(db, deviceId, frame, now);
  return frame;
}

/** The last frame stored for a device, or null before its first render. */
export async function lastFrame(
  db: Db,
  deviceId: string,
): Promise<Frame | null> {
  const rows = await db
    .select()
    .from(frames)
    .where(eq(frames.deviceId, deviceId))
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    return null;
  }
  return {
    etag: row.etag,
    format: row.format as FrameFormat,
    refresh: row.refresh as RefreshKind,
    body: new Uint8Array(row.body),
    png: new Uint8Array(row.png),
    renderedAt: row.renderedAt,
  };
}

/** Records that the device's cached frame was sent at `at`. */
export async function recordFrameSent(
  db: Db,
  deviceId: string,
  at: Date,
): Promise<void> {
  await db.update(frames).set({ sentAt: at }).where(eq(frames.deviceId, deviceId));
}

/** The hash of a frame's inputs, hex-encoded (the `ETag` without its quotes). */
export function frameInputHash(inputs: FrameInputs): string {
  return createHash('sha256').update(canonicalise(inputs)).digest('hex');
}

/** The HTTP `ETag` for a frame: its input hash, quoted (a strong validator). */
export function frameEtag(inputs: FrameInputs): string {
  return `"${frameInputHash(inputs)}"`;
}

/**
 * Whether an `If-None-Match` value covers `etag`: any of its comma-separated
 * validators match, weakly, or it is `*`. This is what makes a poll a `304`.
 */
export function ifNoneMatchSatisfied(
  header: string | null,
  etag: string,
): boolean {
  if (header === null) {
    return false;
  }
  const current = stripWeak(etag);
  return header.split(',').some((candidate) => {
    const value = candidate.trim();
    return value === '*' || stripWeak(value) === current;
  });
}

/** Gzips a body when that is smaller, so transfers are fast over Wi-Fi (#20). */
export function encodeBody(raw: Uint8Array): EncodedBody {
  const gzipped = gzipSync(raw);
  return gzipped.length < raw.length
    ? { body: gzipped, contentEncoding: 'gzip' }
    : { body: raw, contentEncoding: null };
}

/** The canonical form of the inputs: stable order, so equal inputs hash equal. */
function canonicalise(inputs: FrameInputs): string {
  return JSON.stringify({
    layout: {
      id: inputs.layout.id,
      widgets: inputs.layout.widgets.map((instance) => ({
        id: instance.id,
        box: instance.box,
        quantise: instance.quantise ?? 'threshold',
      })),
    },
    data: inputs.data,
    badge: inputs.badge,
    attention: inputs.attention,
    format: inputs.format,
  });
}

/** Writes (or replaces) a device's cached frame and its render time. */
async function storeFrame(
  db: Db,
  deviceId: string,
  frame: Frame,
  now: Date,
): Promise<void> {
  const values = {
    deviceId,
    etag: frame.etag,
    format: frame.format,
    refresh: frame.refresh,
    body: Buffer.from(frame.body),
    png: Buffer.from(frame.png),
    renderedAt: now,
    sentAt: now,
  };
  await db
    .insert(frames)
    .values(values)
    .onConflictDoUpdate({ target: frames.deviceId, set: values });
}

/** Drops a weak-validator prefix (`W/`) when comparing ETags. */
function stripWeak(etag: string): string {
  return etag.startsWith('W/') ? etag.slice(2) : etag;
}
