/**
 * Golden-frame test helper (web/SPEC.md, Testing Decisions → Seam 2).
 *
 * A golden frame is committed as three files under `test/golden-frames/`:
 * - `<name>.png`   the quantised frame, for human review in diffs
 * - `<name>.gray2` the packed `gray2` bytes the panel would receive
 * - `<name>.bw1`   the packed `bw1` bytes
 *
 * Comparisons are exact: the packed bodies byte-for-byte, and the PNG by its
 * decoded pixels (so a zlib version change can't fail the goldens). Rendering
 * is deterministic — bundled fonts, injected fixtures, no network. When a frame
 * is meant to change, regenerate the goldens with the explicit command:
 *
 *   pnpm --filter web update-goldens
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { decodeGrayPng } from '../src/rendering/png';
import type { RenderedFrame } from '../src/rendering';

const GOLDEN_DIR = fileURLToPath(new URL('./golden-frames/', import.meta.url));

const PARTS = ['png', 'gray2', 'bw1'] as const;
type GoldenPart = (typeof PARTS)[number];

/** True when the goldens should be (re)written instead of compared. */
export const updateGoldens = ['1', 'true', 'yes'].includes(
  (process.env.UPDATE_GOLDENS ?? '').toLowerCase(),
);

/**
 * Compares a rendered frame against its committed goldens. With
 * `UPDATE_GOLDENS=1`, writes the goldens and returns instead of comparing.
 */
export async function expectGoldenFrame(
  name: string,
  frame: RenderedFrame,
): Promise<void> {
  if (updateGoldens) {
    await writeGoldenFrame(name, frame);
    return;
  }
  await compareGoldenFrame(name, frame);
}

/** Writes `<name>.png`, `<name>.gray2` and `<name>.bw1` to the golden folder. */
export async function writeGoldenFrame(
  name: string,
  frame: RenderedFrame,
): Promise<void> {
  await mkdir(GOLDEN_DIR, { recursive: true });
  for (const part of PARTS) {
    await writeFile(goldenPath(name, part), frame[part]);
  }
}

/**
 * Throws a readable, byte-level diff when the frame does not match its
 * committed goldens.
 */
export async function compareGoldenFrame(
  name: string,
  frame: RenderedFrame,
): Promise<void> {
  const problems: string[] = [];
  for (const part of PARTS) {
    const path = goldenPath(name, part);
    let expected: Uint8Array;
    try {
      expected = await readFile(path);
    } catch {
      throw new Error(
        `golden frame ${name}.${part} is missing (${path}).\n` +
          `Generate it with: pnpm --filter web update-goldens`,
      );
    }
    const difference = describeDifference(
      comparable(part, expected),
      comparable(part, frame[part]),
    );
    if (difference !== null) {
      problems.push(`${name}.${part}: ${difference}`);
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `golden frame ${name} does not match the rendered frame:\n` +
        problems.map((problem) => `  - ${problem}`).join('\n') +
        `\nIf this change is intended, regenerate the goldens with: pnpm --filter web update-goldens`,
    );
  }
}

/**
 * The bytes a part is compared by. Packed bodies are compared raw; the PNG is
 * compared as decoded pixels, so goldens survive a zlib version change.
 */
function comparable(part: GoldenPart, bytes: Uint8Array): Uint8Array {
  if (part !== 'png') {
    return bytes;
  }
  try {
    return decodeGrayPng(bytes).pixels;
  } catch (cause) {
    throw new Error(`golden frame PNG could not be decoded: ${String(cause)}`);
  }
}

function goldenPath(name: string, part: GoldenPart): string {
  return `${GOLDEN_DIR}${name}.${part}`;
}

/** A one-line, human-readable description of how two byte arrays differ. */
function describeDifference(
  expected: Uint8Array,
  actual: Uint8Array,
): string | null {
  if (expected.length !== actual.length) {
    return `length differs: expected ${expected.length} bytes, got ${actual.length}`;
  }
  let first = -1;
  let differing = 0;
  for (let i = 0; i < expected.length; i += 1) {
    if (expected[i] !== actual[i]) {
      if (first < 0) {
        first = i;
      }
      differing += 1;
    }
  }
  if (differing === 0) {
    return null;
  }
  const percent = ((differing / expected.length) * 100).toFixed(2);
  return (
    `${differing} of ${expected.length} bytes differ (${percent}%), ` +
    `first at byte ${first}: expected ${hex(expected[first])}, got ${hex(actual[first])}`
  );
}

function hex(byte: number): string {
  return `0x${byte.toString(16).padStart(2, '0')}`;
}
