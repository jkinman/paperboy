import { describe, expect, it } from 'vitest';

import {
  BW1_BYTES,
  GRAY2_BYTES,
  PANEL_HEIGHT,
  PANEL_PIXELS,
  PANEL_WIDTH,
  packBw1,
  packGray2,
  unpackBw1,
  unpackGray2,
} from '../src/index';

describe('panel geometry', () => {
  it('is the 800x480 panel the spec describes', () => {
    expect(PANEL_WIDTH).toBe(800);
    expect(PANEL_HEIGHT).toBe(480);
    expect(PANEL_PIXELS).toBe(384_000);
  });
});

describe('gray2', () => {
  it('packs a full 800x480 panel into exactly 96,000 bytes', () => {
    expect(GRAY2_BYTES).toBe(96_000);
    expect(packGray2(new Uint8Array(PANEL_PIXELS))).toHaveLength(96_000);
  });

  it('encodes 0 as black and 3 as white, most significant pixel first', () => {
    const black = packGray2(new Uint8Array(PANEL_PIXELS));
    expect(black[0]).toBe(0x00);

    const white = packGray2(new Uint8Array(PANEL_PIXELS).fill(3));
    expect(white[0]).toBe(0xff);

    // Levels 0,1,2,3 -> 00 01 10 11 -> 0b00011011 -> 0x1b.
    const ramp = new Uint8Array(PANEL_PIXELS);
    ramp.set([0, 1, 2, 3], 0);
    expect(packGray2(ramp)[0]).toBe(0x1b);
  });

  it('decodes each packed byte back into four levels, most significant first', () => {
    const bytes = new Uint8Array(GRAY2_BYTES);
    bytes.set([0x1b, 0xe4], 0); // 0,1,2,3 then 3,2,1,0
    expect(Array.from(unpackGray2(bytes).slice(0, 8))).toEqual([
      0, 1, 2, 3, 3, 2, 1, 0,
    ]);
  });

  it('round-trips every level losslessly', () => {
    const pixels = new Uint8Array(PANEL_PIXELS);
    for (let i = 0; i < pixels.length; i += 1) {
      pixels[i] = (i * 5 + (i >> 7)) % 4;
    }

    const roundTripped = unpackGray2(packGray2(pixels));

    expect(roundTripped).toHaveLength(PANEL_PIXELS);
    expect(roundTripped).toEqual(pixels);
  });

  it('rejects a buffer that is not the full panel', () => {
    expect(() => packGray2(new Uint8Array(PANEL_PIXELS - 1))).toThrow();
    expect(() => unpackGray2(new Uint8Array(GRAY2_BYTES - 1))).toThrow();
  });

  it('rejects a level outside 0..3', () => {
    const pixels = new Uint8Array(PANEL_PIXELS);
    pixels[10] = 4;
    expect(() => packGray2(pixels)).toThrow();
  });
});

describe('bw1', () => {
  it('packs a full screen into exactly 48,000 bytes', () => {
    expect(BW1_BYTES).toBe(48_000);
    expect(packBw1(new Uint8Array(PANEL_PIXELS))).toHaveLength(48_000);
  });

  it('encodes 1 as white and 0 as black, most significant pixel first', () => {
    const white = packBw1(new Uint8Array(PANEL_PIXELS).fill(1));
    expect(white[0]).toBe(0xff);

    const black = packBw1(new Uint8Array(PANEL_PIXELS));
    expect(black[0]).toBe(0x00);

    // Pixels 1,0,1,0,1,0,1,0 -> 0b10101010 -> 0xaa.
    const stripes = new Uint8Array(PANEL_PIXELS);
    stripes.set([1, 0, 1, 0, 1, 0, 1, 0], 0);
    expect(packBw1(stripes)[0]).toBe(0xaa);
  });

  it('decodes each packed byte back into eight pixels, most significant first', () => {
    const bytes = new Uint8Array(BW1_BYTES);
    bytes[0] = 0xaa; // 1,0,1,0,1,0,1,0
    expect(Array.from(unpackBw1(bytes).slice(0, 8))).toEqual([
      1, 0, 1, 0, 1, 0, 1, 0,
    ]);
  });

  it('round-trips a full screen losslessly', () => {
    const pixels = new Uint8Array(PANEL_PIXELS);
    for (let i = 0; i < pixels.length; i += 1) {
      pixels[i] = (i >> 3) & 1;
    }

    expect(unpackBw1(packBw1(pixels))).toEqual(pixels);
  });

  it('packs a window into w*h/8 bytes and round-trips it', () => {
    const window = { x: 16, y: 24, w: 64, h: 32 };
    const pixels = new Uint8Array(window.w * window.h);
    for (let i = 0; i < pixels.length; i += 1) {
      pixels[i] = i % 3 === 0 ? 1 : 0;
    }

    const bytes = packBw1(pixels, window);

    expect(bytes).toHaveLength(256); // 64 * 32 / 8
    expect(unpackBw1(bytes, window)).toEqual(pixels);
  });

  it('packs a full-height 8px-wide window into h bytes', () => {
    const window = { x: 792, y: 0, w: 8, h: 480 };
    const pixels = new Uint8Array(window.w * window.h);
    for (let i = 0; i < pixels.length; i += 1) {
      pixels[i] = i & 1;
    }

    const bytes = packBw1(pixels, window);

    expect(bytes).toHaveLength(480);
    expect(unpackBw1(bytes, window)).toEqual(pixels);
  });

  it('rejects a window whose x is not a multiple of 8', () => {
    expect(() =>
      packBw1(new Uint8Array(64 * 32), { x: 4, y: 0, w: 64, h: 32 }),
    ).toThrow();
    expect(() =>
      unpackBw1(new Uint8Array(256), { x: 4, y: 0, w: 64, h: 32 }),
    ).toThrow();
  });

  it('rejects a window whose width is not a multiple of 8', () => {
    expect(() =>
      packBw1(new Uint8Array(60 * 32), { x: 0, y: 0, w: 60, h: 32 }),
    ).toThrow();
  });

  it('rejects a window that hangs off the panel or is empty', () => {
    expect(() =>
      packBw1(new Uint8Array(8 * 8), { x: 796, y: 0, w: 8, h: 8 }),
    ).toThrow();
    expect(() =>
      packBw1(new Uint8Array(0), { x: 0, y: 0, w: 8, h: 0 }),
    ).toThrow();
  });

  it('rejects a pixel value other than 0 or 1', () => {
    const pixels = new Uint8Array(PANEL_PIXELS);
    pixels[3] = 2;
    expect(() => packBw1(pixels)).toThrow();
  });
});
