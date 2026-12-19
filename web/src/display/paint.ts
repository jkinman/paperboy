import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

export const PANEL_SHADES = [0x00, 0x55, 0xaa, 0xff] as const;

export interface PaintableFrame {
  readonly pixels: Uint8Array;
}

export function drawFrame(
  canvas: HTMLCanvasElement | null,
  frame: PaintableFrame | null,
): void {
  if (canvas === null) {
    return;
  }
  const context = canvas.getContext('2d');
  if (context === null) {
    return;
  }

  const image = context.createImageData(PANEL_WIDTH, PANEL_HEIGHT);
  if (frame === null) {
    image.data.fill(0xff);
  } else {
    for (let index = 0; index < PANEL_WIDTH * PANEL_HEIGHT; index += 1) {
      const shade = PANEL_SHADES[frame.pixels[index]] ?? 0xff;
      const offset = index * 4;
      image.data[offset] = shade;
      image.data[offset + 1] = shade;
      image.data[offset + 2] = shade;
      image.data[offset + 3] = 0xff;
    }
  }
  context.putImageData(image, 0, 0);
}
