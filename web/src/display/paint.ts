import {
  PANEL_HEIGHT,
  PANEL_WIDTH,
  type FrameWindow,
  type RefreshKind,
} from 'protocol';

import type { RefreshStep } from '../emulator/refresh';

export const PANEL_SHADES = [0x00, 0x55, 0xaa, 0xff] as const;

export const WHOLE_PANEL: FrameWindow = {
  x: 0,
  y: 0,
  w: PANEL_WIDTH,
  h: PANEL_HEIGHT,
};

export interface PaintableFrame {
  readonly pixels: Uint8Array;
  readonly window?: FrameWindow;
}

export function refreshRegion(frame: {
  readonly refresh: RefreshKind;
  readonly window?: FrameWindow;
}): FrameWindow {
  if (frame.refresh === 'partial' && frame.window !== undefined) {
    return frame.window;
  }
  return WHOLE_PANEL;
}

export function stepRegion(
  step: Pick<RefreshStep, 'region'>,
  frame: { readonly window?: FrameWindow },
): FrameWindow {
  return step.region === 'window' && frame.window !== undefined
    ? frame.window
    : WHOLE_PANEL;
}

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
