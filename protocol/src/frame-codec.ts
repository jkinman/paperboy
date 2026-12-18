/**
 * Frame codec for protocol v1 (see protocol/SPEC.md#frame-body).
 *
 * The frame body is raw, packed, row-major, top-left first, most significant
 * pixel first:
 *
 * - `gray2` is 4 pixels per byte, 2 bits each, `0` = black and `3` = white.
 *   A full 800x480 panel is always exactly 96,000 bytes.
 * - `bw1` is 8 pixels per byte, 1 bit each, `1` = white and `0` = black.
 *   A full screen is exactly 48,000 bytes; a partial
 *   window body covers only its rectangle, `w * h / 8` bytes.
 *
 * A window's `x` and `w` are multiples of 8, so every row maps onto whole
 * bytes. Packing and unpacking a window operate on the window's own `w * h`
 * pixels: the caller places the result at `(x, y)` on the panel.
 */

export const PANEL_WIDTH = 800;
export const PANEL_HEIGHT = 480;
export const PANEL_PIXELS = PANEL_WIDTH * PANEL_HEIGHT;

export const GRAY2_LEVELS = 4;
export const GRAY2_BLACK = 0;
export const GRAY2_WHITE = GRAY2_LEVELS - 1;

export const BW1_BLACK = 0;
export const BW1_WHITE = 1;

/** Bytes in a full-panel `gray2` body: 96,000. */
export const GRAY2_BYTES = PANEL_PIXELS / GRAY2_LEVELS;
/** Bytes in a full-screen `bw1` body: 48,000. */
export const BW1_BYTES = PANEL_PIXELS / 8;

/** 4-level gray pixels, row-major from the top-left, each 0..3. */
export type Gray2Pixels = Uint8Array;
/** 1-bit pixels, row-major from the top-left, each 0 (black) or 1 (white). */
export type Bw1Pixels = Uint8Array;

/** A refresh rectangle. `x` and `w` are multiples of 8. */
export interface FrameWindow {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The whole panel, used when no window is given. */
export const FULL_SCREEN: FrameWindow = {
  x: 0,
  y: 0,
  w: PANEL_WIDTH,
  h: PANEL_HEIGHT,
};

/**
 * Packs a full panel of 4-level gray pixels into a `gray2` body.
 * 4 pixels per byte, most significant first, `0` = black and `3` = white.
 */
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

/**
 * Unpacks a `gray2` body into a full panel of 4-level gray pixels.
 * The inverse of {@link packGray2}, lossless for every level.
 */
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

/**
 * Packs 1-bit pixels into a `bw1` body. Without a window this is the whole
 * screen (48,000 bytes); with one it is the window's `w * h / 8` bytes.
 * 8 pixels per byte, most significant first, `1` = white.
 */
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

/**
 * Unpacks a `bw1` body into 1-bit pixels. Without a window this is the whole
 * screen; with one it is the window's `w * h` pixels. The inverse of
 * {@link packBw1}, lossless.
 */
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

/** Checks and returns a window, defaulting to the full screen. */
export function resolveWindow(window?: FrameWindow): FrameWindow {
  const resolved = window ?? FULL_SCREEN;
  assertWindow(resolved);
  return resolved;
}

/** Bytes in a `bw1` body for a window: `w * h / 8`. */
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
