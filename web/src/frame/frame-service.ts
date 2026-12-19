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
 * Inputs changing (a source update, a badge toggle, a layout switch) is a new
 * frame, and the **refresh planner** ({@link planRefresh}, #11) then diffs it
 * against the device's last frame to pick `full`, `fast` or `partial`. The last
 * rendered 4-gray body, the layout id and the last full time are kept with the
 * frame so the next diff has something to compare against. When the inputs
 * change but the pixels do not, the frame the device is showing is re-sent under
 * the new `ETag`, so its validator advances without a needless refresh.
 *
 * Rendering is the only thing that writes `renderedAt`, so it is observable
 * that a `304` of unchanged inputs did no work; the clock is injected, so it
 * stays deterministic.
 */

import { createHash } from 'node:crypto';

import { eq } from 'drizzle-orm';
import {
  PANEL_WIDTH,
  type FrameFormat,
  type FrameWindow,
  type RefreshKind,
} from 'protocol';

import type { Db } from '../db/client';
import { frames, type DeviceMode } from '../db/schema';
import {
  helloLayout,
  render,
  type Layout,
  type RenderedFrame,
  type WidgetData,
} from '../rendering';
import { planRefresh, type RefreshPlan } from './refresh-planner';

/** Bytes in one row of a full-screen `bw1` body: 800 / 8. */
const BW1_ROW_BYTES = PANEL_WIDTH / 8;

/** Everything a frame is a function of. A change in any of these is a new frame. */
export interface FrameInputs {
  /** The device's active layout (web/SPEC.md → Layout). */
  readonly layout: Layout;
  /** The data the layout's widgets render from; widgets never fetch. */
  readonly data: WidgetData;
  /** Whether the cycling/pinned badge is drawn (#17). */
  readonly badge: boolean;
  /** The device's cycling/pinned mode, which picks the badge's glyph (#17). */
  readonly mode: DeviceMode;
  /** Whether an agent attention request is shown (#83). */
  readonly attention: boolean;
  /**
   * The body format the device asked for. The refresh planner overrides it to
   * match the protocol: a `full` frame is always `gray2`, and `fast`/`partial`
   * are always `bw1`.
   */
  readonly format: FrameFormat;
}

/** A frame as the service caches and serves it. */
export interface Frame {
  /** The quoted `ETag`: the hash of the inputs. */
  readonly etag: string;
  readonly format: FrameFormat;
  readonly refresh: RefreshKind;
  /** The packed frame body: 96,000 bytes for a full `gray2`, the window for a partial. */
  readonly body: Uint8Array;
  /** The quantised frame as a PNG, for the dashboard thumbnail. */
  readonly png: Uint8Array;
  /** When it was rendered; unchanged when a poll is served from cache. */
  readonly renderedAt: Date;
  /** The `X-Paperboy-Window` of a `partial` frame; absent otherwise. */
  readonly window?: FrameWindow;
  /** The layout this frame was rendered from, or null for a pre-#11 row. */
  readonly layoutId: string | null;
  /** When the device last got a `full` refresh, or null for a pre-#11 row. */
  readonly lastFullAt: Date | null;
  /** The last rendered 4-gray body (packed), or null for a pre-#11 row. */
  readonly gray2: Uint8Array | null;
}

/** Options for {@link frameFor}. */
export interface FrameForOptions {
  /**
   * `GET /frame?full=1` or a button press (`POST /button`, #17): the device
   * always gets a full gray frame, even when nothing changed (#11).
   */
  readonly forceFull?: boolean;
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
    mode: 'pinned',
    attention: false,
    format: 'gray2',
  };
}

/**
 * The frame for a device's current inputs: returned from the device's cache
 * when the inputs are unchanged, otherwise rendered, planned and cached. Never
 * renders when the hash matches (web/SPEC.md → Pipeline: "otherwise return
 * 304"), except for `?full=1`, which always draws a full frame.
 */
export async function frameFor(
  db: Db,
  deviceId: string,
  inputs: FrameInputs,
  now: Date,
  options: FrameForOptions = {},
): Promise<Frame> {
  const forceFull = options.forceFull === true;
  const etag = frameEtag(inputs);
  const previous = await lastFrame(db, deviceId);

  // Same inputs, no work: the caller decides 200 from cache or 304. A forced
  // full skips this, because the device wants a gray frame the cache may not be.
  if (!forceFull && previous !== null && previous.etag === etag) {
    return previous;
  }

  const rendered = await render(inputs.layout, inputs.data, {
    badge: inputs.badge ? inputs.mode : null,
  });
  const plan: RefreshPlan =
    previous === null
      ? { kind: 'full' }
      : planRefresh({
          forceFull,
          previous,
          layoutId: inputs.layout.id,
          nextGray2: rendered.gray2,
          now,
        });

  if (plan.kind === 'none') {
    // The inputs changed but the pixels did not: the panel is already right.
    // Re-send the frame the device is showing under the new ETag, so its
    // validator advances without a needless refresh.
    if (previous === null) {
      throw new Error('the refresh planner chose `none` with no previous frame');
    }
    const frame: Frame = {
      ...previous,
      etag,
      renderedAt: now,
      layoutId: inputs.layout.id,
      gray2: rendered.gray2,
    };
    await storeFrame(db, deviceId, frame, now);
    return frame;
  }

  const frame = buildFrame(plan, etag, rendered, inputs, previous, now);
  await storeFrame(db, deviceId, frame, now);
  return frame;
}

/**
 * Renders `inputs` as a full `gray2` frame and touches no stored state: the
 * browser view's read-only path (ADR 0013). A real device poll goes through
 * {@link frameFor}, which caches the frame and plans its refresh; a view must
 * not, because that per-device frame is what the refresh planner diffs against.
 */
export async function renderFullFrame(
  inputs: FrameInputs,
  now: Date,
): Promise<Frame> {
  const rendered = await render(inputs.layout, inputs.data, {
    badge: inputs.badge ? inputs.mode : null,
  });
  return fullFrame(frameEtag(inputs), inputs, rendered, now);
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
    window: row.window === null ? undefined : parseWindow(row.window),
    layoutId: row.layoutId,
    lastFullAt: row.lastFullAt,
    gray2: row.gray2 === null ? null : new Uint8Array(row.gray2),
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

/**
 * The packed `bw1` bytes for a refresh window, sliced out of the full-screen
 * pack the renderer produces. `x` and `w` are multiples of 8, so each window row
 * is a whole run of bytes.
 */
export function sliceBw1Window(
  packed: Uint8Array,
  window: FrameWindow,
): Uint8Array {
  const bytesPerRow = window.w / 8;
  const firstColumn = window.x / 8;
  const sliced = new Uint8Array(bytesPerRow * window.h);
  for (let row = 0; row < window.h; row += 1) {
    const source = (window.y + row) * BW1_ROW_BYTES + firstColumn;
    sliced.set(packed.subarray(source, source + bytesPerRow), row * bytesPerRow);
  }
  return sliced;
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

/** The frame for a `full` plan: a full `gray2` body rendered from `inputs`. */
function fullFrame(
  etag: string,
  inputs: FrameInputs,
  rendered: RenderedFrame,
  now: Date,
): Frame {
  return {
    etag,
    format: 'gray2',
    refresh: 'full',
    body: rendered.gray2,
    png: rendered.png,
    renderedAt: now,
    layoutId: inputs.layout.id,
    lastFullAt: now,
    gray2: rendered.gray2,
  };
}

/** Builds the frame for a `full`, `fast` or `partial` plan. */
function buildFrame(
  plan: Exclude<RefreshPlan, { kind: 'none' }>,
  etag: string,
  rendered: RenderedFrame,
  inputs: FrameInputs,
  previous: Frame | null,
  now: Date,
): Frame {
  const common = {
    etag,
    png: rendered.png,
    renderedAt: now,
    layoutId: inputs.layout.id,
    gray2: rendered.gray2,
  } as const;

  if (plan.kind === 'full') {
    return fullFrame(etag, inputs, rendered, now);
  }

  // A fast or partial refresh is 1-bit, so it does not reset the full clock: the
  // next 30-minute full is measured from the last actual full.
  const lastFullAt = previous?.lastFullAt ?? now;
  if (plan.kind === 'fast') {
    return {
      ...common,
      format: 'bw1',
      refresh: 'fast',
      body: rendered.bw1,
      lastFullAt,
    };
  }

  return {
    ...common,
    format: 'bw1',
    refresh: 'partial',
    body: sliceBw1Window(rendered.bw1, plan.window),
    window: plan.window,
    lastFullAt,
  };
}

/** The canonical form of the inputs: stable order, so equal inputs hash equal. */
function canonicalise(inputs: FrameInputs): string {
  return JSON.stringify({
    layout: {
      id: inputs.layout.id,
      widgets: inputs.layout.widgets.map((instance) => ({
        id: instance.id,
        type: instance.type,
        settings: instance.settings,
        box: instance.box,
        quantise: instance.quantise ?? 'threshold',
      })),
    },
    data: inputs.data,
    // The badge's identity is which glyph is drawn: none, cycling or pinned.
    // The mode only matters when the badge is shown, so a mode change with the
    // badge off is not a new frame.
    badge: inputs.badge ? inputs.mode : false,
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
    layoutId: frame.layoutId,
    lastFullAt: frame.lastFullAt,
    window: frame.window === undefined ? null : formatWindow(frame.window),
    gray2: frame.gray2 === null ? null : Buffer.from(frame.gray2),
  };
  await db
    .insert(frames)
    .values(values)
    .onConflictDoUpdate({ target: frames.deviceId, set: values });
}

/** `x,y,w,h`, the wire form of a refresh window (protocol/SPEC.md). */
function formatWindow(window: FrameWindow): string {
  return `${window.x},${window.y},${window.w},${window.h}`;
}

/** Parses the stored `x,y,w,h` back into a refresh window. */
function parseWindow(value: string): FrameWindow {
  const [x, y, w, h] = value.split(',').map(Number);
  return { x, y, w, h };
}

/** Drops a weak-validator prefix (`W/`) when comparing ETags. */
function stripWeak(etag: string): string {
  return etag.startsWith('W/') ? etag.slice(2) : etag;
}
