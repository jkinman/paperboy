import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { decodeGrayPng } from '../src/rendering/png';
import type { RenderedFrame } from '../src/rendering';

const GOLDEN_DIR = fileURLToPath(new URL('./golden-frames/', import.meta.url));

const PARTS = ['png', 'gray2', 'bw1'] as const;
type GoldenPart = (typeof PARTS)[number];

export const updateGoldens = ['1', 'true', 'yes'].includes(
  (process.env.UPDATE_GOLDENS ?? '').toLowerCase(),
);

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

export async function writeGoldenFrame(
  name: string,
  frame: RenderedFrame,
): Promise<void> {
  await mkdir(GOLDEN_DIR, { recursive: true });
  for (const part of PARTS) {
    await writeFile(goldenPath(name, part), frame[part]);
  }
}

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
