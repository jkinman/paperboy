/**
 * The refresh planner (web/SPEC.md → Frame service, protocol/SPEC.md →
 * Refresh policy).
 *
 * The server owns the refresh kind. Given the frame it is about to send and the
 * device's last frame, it picks one of three refreshes (protocol v1):
 *
 * - `full` (`gray2`, 4 grays, flashes): a layout change, a button press, the
 *   first frame, or once 30 minutes have passed since the last full.
 * - `partial` (`bw1` window, `X-Paperboy-Window`): a small change. The window is
 *   the changed bounding box, aligned to multiples of 8 on `x` and `w`.
 * - `fast` (`bw1`, whole screen): a change too large to be worth a window.
 *
 * It also reports `none` when the input changed but the rendered pixels did not
 * (a source update that rounds to the same picture), so the frame service can
 * re-send what the device already shows rather than a needless refresh. The diff
 * is on the 4-gray pixels, and the changed box is aligned so every window row
 * maps onto whole bytes.
 */

import {
  PANEL_HEIGHT,
  PANEL_PIXELS,
  PANEL_WIDTH,
  unpackGray2,
  type FrameWindow,
} from 'protocol';

/**
 * A full refresh is forced once this long has passed since the last one, so
 * ghosting never builds up (protocol/SPEC.md → Refresh policy, user story 17).
 */
export const FULL_REFRESH_INTERVAL_MS = 30 * 60 * 1000;

/**
 * The largest changed box sent as a `partial`: a quarter of the panel (96,000
 * px). A partial that big still transfers a quarter of a fast body and refreshes
 * in about a fifth of the time; anything larger is not worth a window, so it
 * becomes a `fast` refresh. A box at most this size is a partial; one larger is
 * a fast.
 */
export const PARTIAL_MAX_PIXELS = PANEL_PIXELS / 4;

/** An axis-aligned rectangle of changed pixels, before 8-px alignment. */
export interface PixelBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** What the planner knows about the device's last frame. */
export interface PreviousFrame {
  /** The layout the last frame was rendered from; null before #11's columns. */
  readonly layoutId: string | null;
  /** The last rendered 4-gray body (packed), or null before the planner knew. */
  readonly gray2: Uint8Array | null;
  /** When the device last got a full refresh, or null. */
  readonly lastFullAt: Date | null;
}

/** The inputs the planner decides from. */
export interface RefreshContext {
  /**
   * The device asked for a full gray frame (`GET /frame?full=1`) or a button
   * press forced one (`POST /button`, #17). Both are always `full`.
   */
  readonly forceFull: boolean;
  /** The device's last frame, or null before its first. */
  readonly previous: PreviousFrame;
  /** The layout the next frame renders from. */
  readonly layoutId: string;
  /** The next frame's packed 4-gray body (96,000 bytes). */
  readonly nextGray2: Uint8Array;
  readonly now: Date;
}

/** The refresh the server should send. `none` means the panel already matches. */
export type RefreshPlan =
  | { readonly kind: 'full' }
  | { readonly kind: 'fast' }
  | { readonly kind: 'partial'; readonly window: FrameWindow }
  | { readonly kind: 'none' };

/**
 * Chooses the refresh kind by diffing the next frame against the device's last
 * one (protocol/SPEC.md → Refresh policy).
 */
export function planRefresh(context: RefreshContext): RefreshPlan {
  const { forceFull, previous, layoutId, nextGray2, now } = context;

  if (forceFull) {
    return { kind: 'full' };
  }

  // The first frame, or one stored before the planner knew its layout, needs
  // gray: there is nothing to diff, or we cannot tell whether the layout moved.
  if (previous.gray2 === null || previous.layoutId === null) {
    return { kind: 'full' };
  }

  if (previous.layoutId !== layoutId) {
    return { kind: 'full' };
  }

  if (
    previous.lastFullAt === null ||
    now.getTime() - previous.lastFullAt.getTime() >= FULL_REFRESH_INTERVAL_MS
  ) {
    return { kind: 'full' };
  }

  const box = changedBox(unpackGray2(previous.gray2), unpackGray2(nextGray2));
  if (box === null) {
    // The inputs changed but the pixels did not: the panel is already right.
    return { kind: 'none' };
  }

  const window = alignWindow(box);
  return window.w * window.h <= PARTIAL_MAX_PIXELS
    ? { kind: 'partial', window }
    : { kind: 'fast' };
}

/**
 * The bounding box of the pixels two 4-gray panels disagree on, or null when
 * they are identical.
 */
export function changedBox(
  previous: Uint8Array,
  next: Uint8Array,
): PixelBox | null {
  let minX = PANEL_WIDTH;
  let minY = PANEL_HEIGHT;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < PANEL_HEIGHT; y += 1) {
    const row = y * PANEL_WIDTH;
    for (let x = 0; x < PANEL_WIDTH; x += 1) {
      if (previous[row + x] !== next[row + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < 0) {
    return null;
  }
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/**
 * Aligns a changed box to a refresh window (protocol/SPEC.md → Frame response
 * headers): `x` rounds down and `w` rounds up to multiples of 8, so every window
 * row maps onto whole bytes, clamped to the panel. `y` and `h` are the exact
 * pixel bounds.
 */
export function alignWindow(box: PixelBox): FrameWindow {
  const x = Math.max(0, Math.floor(box.x / 8) * 8);
  const right = Math.min(
    PANEL_WIDTH,
    Math.ceil((box.x + box.w) / 8) * 8,
  );
  return { x, y: box.y, w: right - x, h: box.h };
}
