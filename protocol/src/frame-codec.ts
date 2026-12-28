export const PANEL_WIDTH = 800;
export const PANEL_HEIGHT = 480;
export const PANEL_PIXELS = PANEL_WIDTH * PANEL_HEIGHT;

export const GRAY2_LEVELS = 4;
export const GRAY2_BLACK = 0;
export const GRAY2_WHITE = GRAY2_LEVELS - 1;

export const BW1_BLACK = 0;
export const BW1_WHITE = 1;

export const GRAY2_BYTES = PANEL_PIXELS / GRAY2_LEVELS;
export const BW1_BYTES = PANEL_PIXELS / 8;

export type Gray2Pixels = Uint8Array;
export type Bw1Pixels = Uint8Array;

export interface FrameWindow {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const FULL_SCREEN: FrameWindow = {
  x: 0,
  y: 0,
  w: PANEL_WIDTH,
  h: PANEL_HEIGHT,
};

export function packGray2(pixels: Gray2Pixels): Uint8Array {
  assertLength(pixels, PANEL_PIXELS, 'gray2 panel');
  const bytes = new Uint8Array(GRAY2_BYTES);
  for (let pixel = 0, byte = 0; pixel < pixels.length; pixel += 4, byte += 1) {
    bytes[byte] =
      (gray2LevelAt(pixels, pixel) << 6) |
      (gray2LevelAt(pixels, pixel + 1) << 4) |
      (gray2LevelAt(pixels, pixel + 2) << 2) |
      gray2LevelAt(pixels, pixel + 3);
  }
  return bytes;
}

export function unpackGray2(bytes: Uint8Array): Gray2Pixels {
  assertLength(bytes, GRAY2_BYTES, 'gray2 body');
  const pixels = new Uint8Array(PANEL_PIXELS);
  for (let pixel = 0, byte = 0; pixel < pixels.length; pixel += 4, byte += 1) {
    const value = bytes[byte];
    pixels[pixel] = (value >> 6) & 3;
    pixels[pixel + 1] = (value >> 4) & 3;
    pixels[pixel + 2] = (value >> 2) & 3;
    pixels[pixel + 3] = value & 3;
  }
  return pixels;
}

export function packBw1(pixels: Bw1Pixels, window?: FrameWindow): Uint8Array {
  const { w, h } = resolveWindow(window);
  const expected = w * h;
  assertLength(pixels, expected, 'bw1 pixels');
  const bytes = new Uint8Array(expected / 8);
  for (let pixel = 0, byte = 0; pixel < expected; pixel += 8, byte += 1) {
    let value = 0;
    for (let bit = 0; bit < 8; bit += 1) {
      if (bw1PixelAt(pixels, pixel + bit) === BW1_WHITE) {
        value |= 1 << (7 - bit);
      }
    }
    bytes[byte] = value;
  }
  return bytes;
}

export function unpackBw1(bytes: Uint8Array, window?: FrameWindow): Bw1Pixels {
  const { w, h } = resolveWindow(window);
  const expected = w * h;
  assertLength(bytes, expected / 8, 'bw1 body');
  const pixels = new Uint8Array(expected);
  for (let pixel = 0, byte = 0; pixel < expected; pixel += 8, byte += 1) {
    const value = bytes[byte];
    for (let bit = 0; bit < 8; bit += 1) {
      pixels[pixel + bit] = (value >> (7 - bit)) & 1;
    }
  }
  return pixels;
}

export function resolveWindow(window?: FrameWindow): FrameWindow {
  const resolved = window ?? FULL_SCREEN;
  assertWindow(resolved);
  return resolved;
}

export function bw1WindowBytes(window?: FrameWindow): number {
  const { w, h } = resolveWindow(window);
  return (w * h) / 8;
}

function gray2LevelAt(pixels: Gray2Pixels, index: number): number {
  const value = pixels[index];
  if (value < GRAY2_BLACK || value > GRAY2_WHITE) {
    throw new RangeError(
      `gray2 pixel ${index} is ${value}, expected an integer 0..3`,
    );
  }
  return value;
}

function bw1PixelAt(pixels: Bw1Pixels, index: number): number {
  const value = pixels[index];
  if (value !== BW1_BLACK && value !== BW1_WHITE) {
    throw new RangeError(
      `bw1 pixel ${index} is ${value}, expected 0 (black) or 1 (white)`,
    );
  }
  return value;
}

function assertWindow(window: FrameWindow): void {
  const { x, y, w, h } = window;
  if (
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    !Number.isInteger(w) ||
    !Number.isInteger(h)
  ) {
    throw new RangeError(
      `window ${x},${y},${w},${h} must be whole pixels`,
    );
  }
  if (x < 0 || y < 0 || w <= 0 || h <= 0) {
    throw new RangeError(
      `window ${x},${y},${w},${h} must be a positive rectangle inside the panel`,
    );
  }
  if (x % 8 !== 0 || w % 8 !== 0) {
    throw new RangeError(
      `window x (${x}) and width (${w}) must be multiples of 8`,
    );
  }
  if (x + w > PANEL_WIDTH || y + h > PANEL_HEIGHT) {
    throw new RangeError(
      `window ${x},${y},${w},${h} does not fit the ${PANEL_WIDTH}x${PANEL_HEIGHT} panel`,
    );
  }
}

function assertLength(source: Uint8Array, expected: number, what: string): void {
  if (source.length !== expected) {
    throw new RangeError(
      `${what} must be ${expected} bytes, got ${source.length}`,
    );
  }
}
