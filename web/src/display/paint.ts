/**
 * Painting a Frame onto the panel canvas, shared by the browser display and the
 * emulator (web/SPEC.md → Browser display → Refresh look, Device emulator).
 *
 * Quiet refresh draws the new Frame immediately, with no e-ink flash delay. A
 * full or fast Refresh redraws the whole panel; a partial Refresh redraws only
 * its window, leaving the rest of the retained Frame untouched. The same
 * helpers also paint one step of the emulator-style flash animation.
 */

import {
  PANEL_HEIGHT,
  PANEL_WIDTH,
  type FrameWindow,
  type RefreshKind,
} from 'protocol';

import type { RefreshStep } from '../emulator/refresh';

/** The panel's grays: black, dark gray, light gray, white — as e-ink shows them. */
export const PANEL_SHADES = [0x00, 0x55, 0xaa, 0xff] as const;

/** The whole 800×480 panel. */
export const WHOLE_PANEL: FrameWindow = {
  x: 0,
  y: 0,
  w: PANEL_WIDTH,
  h: PANEL_HEIGHT,
};

/** The pixels a painter needs from a decoded Frame. */
export interface PaintableFrame {
  readonly pixels: Uint8Array;
  /** The rectangle a partial Frame covered, when there was one. */
  readonly window?: FrameWindow;
}

/** The rectangle of the panel a Frame's Refresh redraws. */
export function refreshRegion(frame: {
  readonly refresh: RefreshKind;
  readonly window?: FrameWindow;
}): FrameWindow {
  if (frame.refresh === 'partial' && frame.window !== undefined) {
    return frame.window;
  }
  return WHOLE_PANEL;
}

/** The rectangle one animation step paints: its window or the whole panel. */
export function stepRegion(
  step: Pick<RefreshStep, 'region'>,
  frame: { readonly window?: FrameWindow },
): FrameWindow {
  return step.region === 'window' && frame.window !== undefined
    ? frame.window
    : WHOLE_PANEL;
}

/** Paints one step of a Refresh animation onto the canvas. */
export function paintStep(
  canvas: HTMLCanvasElement,
  step: RefreshStep,
  frame: PaintableFrame,
): void {
  const region = stepRegion(step, frame);
  if (step.look === 'frame') {
    drawFrame(canvas, frame, region);
    return;
  }
  fillRegion(canvas, step.look === 'flash-black' ? 0x00 : 0xff, region);
}

/** Paints a decoded Frame onto the canvas, whole or only a partial's window. */
export function drawFrame(
  canvas: HTMLCanvasElement | null,
  frame: PaintableFrame | null,
  window?: FrameWindow,
): void {
  if (canvas === null) {
    return;
  }
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }

  const region = window ?? WHOLE_PANEL;
  const image = context.createImageData(region.w, region.h);
  if (frame === null) {
    image.data.fill(0xff);
  } else {
    for (let row = 0; row < region.h; row += 1) {
      for (let column = 0; column < region.w; column += 1) {
        const level =
          frame.pixels[(region.y + row) * PANEL_WIDTH + region.x + column];
        const shade = PANEL_SHADES[level] ?? 0xff;
        const offset = (row * region.w + column) * 4;
        image.data[offset] = shade;
        image.data[offset + 1] = shade;
        image.data[offset + 2] = shade;
        image.data[offset + 3] = 0xff;
      }
    }
  }
  context.putImageData(image, region.x, region.y);
}

/** Fills one rectangle with a solid gray, for a refresh's flash. */
export function fillRegion(
  canvas: HTMLCanvasElement,
  shade: number,
  region: FrameWindow,
): void {
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }
  context.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
  context.fillRect(region.x, region.y, region.w, region.h);
}
