import {
  PANEL_HEIGHT,
  PANEL_PIXELS,
  PANEL_WIDTH,
  unpackGray2,
  type FrameWindow,
} from 'protocol';

export const FULL_REFRESH_INTERVAL_MS = 30 * 60 * 1000;

export const PARTIAL_MAX_PIXELS = PANEL_PIXELS / 4;

export interface PixelBox {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface PreviousFrame {
  readonly layoutId: string | null;
  readonly gray2: Uint8Array | null;
  readonly lastFullAt: Date | null;
}

export interface RefreshContext {
  readonly forceFull: boolean;
  readonly previous: PreviousFrame;
  readonly layoutId: string;
  readonly nextGray2: Uint8Array;
  readonly now: Date;
}

export type RefreshPlan =
  | { readonly kind: 'full' }
  | { readonly kind: 'fast' }
  | { readonly kind: 'partial'; readonly window: FrameWindow }
  | { readonly kind: 'none' };

export function planRefresh(context: RefreshContext): RefreshPlan {
  const { forceFull, previous, layoutId, nextGray2, now } = context;

  if (forceFull) {
    return { kind: 'full' };
  }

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
    return { kind: 'none' };
  }

  const window = alignWindow(box);
  return window.w * window.h <= PARTIAL_MAX_PIXELS
    ? { kind: 'partial', window }
    : { kind: 'fast' };
}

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

export function alignWindow(box: PixelBox): FrameWindow {
  const x = Math.max(0, Math.floor(box.x / 8) * 8);
  const right = Math.min(
    PANEL_WIDTH,
    Math.ceil((box.x + box.w) / 8) * 8,
  );
  return { x, y: box.y, w: right - x, h: box.h };
}
