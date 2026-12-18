/**
 * A minimal, deterministic grayscale PNG encoder.
 *
 * The frame renderer returns the *quantised* frame as a PNG (what the panel
 * actually shows), so the committed golden PNG is a faithful, reviewable
 * picture of the 4-gray output — including the difference between thresholded
 * text and dithered charts. Encoding it here avoids a rasteriser dependency and
 * keeps the bytes reproducible (fixed deflate, no timestamps).
 */

import { crc32, deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);

/**
 * Encodes 8-bit grayscale pixels (values 0..255, row-major) as a PNG.
 * The caller scales its levels to 0..255.
 */
export function encodeGrayPng(
  pixels: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  if (pixels.length !== width * height) {
    throw new RangeError(
      `png pixels must be ${width * height}, got ${pixels.length}`,
    );
  }

  // Each scanline is prefixed with its filter byte (0 = none).
  const raw = Buffer.alloc(height * (width + 1));
  for (let y = 0; y < height; y += 1) {
    const row = y * (width + 1);
    raw[row] = 0;
    raw.set(pixels.subarray(y * width, (y + 1) * width), row + 1);
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 0; // color type: grayscale
  // bytes 10..12 stay 0: deflate compression, adaptive filtering, no interlace

  return concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), Buffer.from(data)]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, checksum]);
}

function concat(parts: Uint8Array[]): Uint8Array {
  return Buffer.concat(parts.map((part) => Buffer.from(part)));
}

/**
 * Decodes a PNG written by {@link encodeGrayPng} back to its grayscale pixels.
 * Only the files this encoder writes are supported (8-bit grayscale, no
 * filtering, no interlace); anything else raises. Comparing decoded pixels
 * rather than compressed bytes keeps goldens stable across zlib versions.
 */
export function decodeGrayPng(png: Uint8Array): {
  width: number;
  height: number;
  pixels: Uint8Array;
} {
  const bytes = Buffer.from(png);
  if (!bytes.subarray(0, 8).equals(Buffer.from(SIGNATURE))) {
    throw new Error('not a PNG: bad signature');
  }
  let width = 0;
  let height = 0;
  const data: Buffer[] = [];
  for (let offset = 8; offset < bytes.length; ) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    const body = bytes.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      if (body[8] !== 8 || body[9] !== 0 || body[12] !== 0) {
        throw new Error('unsupported PNG: expected 8-bit grayscale, non-interlaced');
      }
    } else if (type === 'IDAT') {
      data.push(body);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }

  const raw = inflateSync(Buffer.concat(data));
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (width + 1);
    if (raw[row] !== 0) {
      throw new Error(`unsupported PNG: filter ${raw[row]} on row ${y}`);
    }
    pixels.set(raw.subarray(row + 1, row + 1 + width), y * width);
  }
  return { width, height, pixels };
}
