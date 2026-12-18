/**
 * Quantisation: turning the rendered grayscale into the panel's 4 grays.
 *
 * Text and UI regions are **thresholded** to the nearest level, giving hard,
 * crisp edges. Charts and images are **dithered** with an ordered 4x4 Bayer
 * matrix, which is deterministic (no error diffusion, no randomness) and reads
 * as a smooth wash on a 4-level panel. The `bw1` body uses the same split: a
 * threshold to black or white, or a 1-bit Bayer dither.
 */

import type { QuantiseMode } from './types';

/** A panel-pixel rectangle to quantise a particular way. */
export interface QuantiseRegion {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly mode: QuantiseMode;
}

/** The panel's 4 gray levels: 0 is black, 3 is white. */
const GRAY_LEVELS = 4;
const GRAY_MAX = GRAY_LEVELS - 1;

/** Ordered dither thresholds, 0..15, tiled over the panel. */
const BAYER_4X4: readonly (readonly number[])[] = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];
const BAYER_LEVELS = 16;

/** Reduces rendered RGBA to luma 0 (black) .. 255 (white), over a white backdrop. */
export function toGray(
  rgba: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const gray = new Uint8Array(width * height);
  for (let pixel = 0, channel = 0; pixel < gray.length; pixel += 1, channel += 4) {
    const alpha = rgba[channel + 3] / 255;
    const opaque = 255 * (1 - alpha);
    const red = rgba[channel] * alpha + opaque;
    const green = rgba[channel + 1] * alpha + opaque;
    const blue = rgba[channel + 2] * alpha + opaque;
    gray[pixel] = Math.round(0.299 * red + 0.587 * green + 0.114 * blue);
  }
  return gray;
}

/** Quantises grayscale to 4 levels (`gray2` pixels): 0 black, 3 white. */
export function quantiseGray2(
  gray: Uint8Array,
  width: number,
  regions: readonly QuantiseRegion[] = [],
): Uint8Array {
  const dithered = ditherMask(gray.length, width, regions);
  const out = new Uint8Array(gray.length);
  for (let pixel = 0; pixel < gray.length; pixel += 1) {
    const level = (gray[pixel] / 255) * GRAY_MAX;
    const value = dithered[pixel]
      ? level + bayer(pixel, width) - 0.5
      : level;
    out[pixel] = clampLevel(Math.round(value));
  }
  return out;
}

/** Quantises grayscale to 1 bit (`bw1` pixels): 0 black, 1 white. */
export function quantiseBw1(
  gray: Uint8Array,
  width: number,
  regions: readonly QuantiseRegion[] = [],
): Uint8Array {
  const dithered = ditherMask(gray.length, width, regions);
  const out = new Uint8Array(gray.length);
  for (let pixel = 0; pixel < gray.length; pixel += 1) {
    const value = gray[pixel] / 255;
    out[pixel] = dithered[pixel]
      ? value > bayer(pixel, width)
        ? 1
        : 0
      : value >= 0.5
        ? 1
        : 0;
  }
  return out;
}

/** For each pixel, 1 when it falls in a `dither` region, else 0. */
function ditherMask(
  pixels: number,
  width: number,
  regions: readonly QuantiseRegion[],
): Uint8Array {
  const mask = new Uint8Array(pixels);
  for (const region of regions) {
    if (region.mode !== 'dither') {
      continue;
    }
    for (let y = region.y; y < region.y + region.h; y += 1) {
      const row = y * width + region.x;
      mask.fill(1, row, row + region.w);
    }
  }
  return mask;
}

/** The ordered-dither threshold at a pixel, in (0, 1). */
function bayer(pixel: number, width: number): number {
  const x = pixel % width;
  const y = Math.floor(pixel / width);
  return (BAYER_4X4[y & 3][x & 3] + 0.5) / BAYER_LEVELS;
}

function clampLevel(value: number): number {
  if (value < 0) {
    return 0;
  }
  if (value > GRAY_MAX) {
    return GRAY_MAX;
  }
  return value;
}
