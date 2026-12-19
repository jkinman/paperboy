import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  bw1WindowBytes,
  buttonRequestSchema,
  frameFormatSchema,
  GRAY2_BYTES,
  HEADERS,
  PANEL_WIDTH,
  pairPairedResponseSchema,
  pairPendingResponseSchema,
  pairRequestSchema,
  statusSchema,
  type ButtonRequest,
  type FrameFormat,
  type FrameWindow,
  type PairRequest,
  type Status,
} from 'protocol';

import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeFrameInputs } from './fake-frame-inputs';
import { blockLayout } from './fixtures';
import { decodeFrameResponse } from './frame-decoder';

export const FIXTURE_DIR = fileURLToPath(
  new URL('../../protocol/fixtures/', import.meta.url),
);

export const updateFixtures = ['1', 'true', 'yes'].includes(
  (process.env.UPDATE_FIXTURES ?? '').toLowerCase(),
);

export interface GeneratedFixture {
  readonly name: string;
  readonly bytes: Uint8Array;
}

export interface PendingFixture {
  readonly name: string;
  readonly todo: string;
}

export const PENDING_FIXTURES: readonly PendingFixture[] = [];

export const PAIR_REQUEST: PairRequest = pairRequestSchema.parse({
  hwId: 'hw-00aa11bb',
  fw: '0.1.0',
  panel: 'uc8179-800x480',
});

export const STATUS_REPORT: Status = statusSchema.parse({
  fw: '0.1.0',
  awakeMs: 4200,
  wakes: 137,
  resetReason: 'power-on',
  rssi: -58,
  heapFree: 184_320,
  refreshCounts: { full: 12, fast: 40, partial: 96 },
  batteryMv: 3968,
  lastError: 'wifi: disconnected',
  log: ['wake: timer 60s', 'frame: 304 untouched'],
});

export const BUTTON_REQUEST: ButtonRequest = buttonRequestSchema.parse({
  key: 'next',
});

const PLACEHOLDER_PAIRING_CODE = 'K7PM2Q';
const PLACEHOLDER_DEVICE_ID = 'device_00000000-0000-4000-8000-000000000000';
const PLACEHOLDER_TOKEN = 'A'.repeat(43);

export async function buildProtocolFixtures(
  api: ApiHarness,
): Promise<GeneratedFixture[]> {
  return [
    ...(await fullFrameFixture(api)),
    ...(await fastFrameFixture()),
    ...(await partialFrameFixture()),
    ...(await pairFixtures(api)),
    ...(await buttonFixtures(api)),
    jsonFile('status.json', STATUS_REPORT),
  ];
}

export async function protocolFixtures(
  api: ApiHarness,
): Promise<GeneratedFixture[]> {
  return [...(await buildProtocolFixtures(api)), ...stubFixtureFiles()];
}

export function stubFixtureFiles(): GeneratedFixture[] {
  return PENDING_FIXTURES.map((pending) =>
    jsonFile(pending.name, { stub: true, todo: pending.todo }),
  );
}

export async function expectCommittedFixtures(api: ApiHarness): Promise<void> {
  const generated = await protocolFixtures(api);

  if (updateFixtures) {
    await mkdir(FIXTURE_DIR, { recursive: true });
    for (const fixture of generated) {
      await writeFile(join(FIXTURE_DIR, fixture.name), fixture.bytes);
    }
    return;
  }

  const problems: string[] = [];
  for (const fixture of generated) {
    const committed = await readCommittedFixture(fixture.name);
    const difference = describeDifference(committed, fixture.bytes);
    if (difference !== null) {
      problems.push(`${fixture.name}: ${difference}`);
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `the committed protocol fixtures drifted from what the server produces:\n` +
        problems.map((problem) => `  - ${problem}`).join('\n') +
        `\nRegenerate them with: pnpm generate-fixtures`,
    );
  }
}

export async function readCommittedFixture(name: string): Promise<Uint8Array> {
  try {
    return new Uint8Array(await readFile(join(FIXTURE_DIR, name)));
  } catch {
    throw new Error(
      `protocol fixture ${name} is missing.\n` +
        `Generate it with: pnpm generate-fixtures`,
    );
  }
}

export interface FrameFixtureMeta {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface FrameFixture {
  readonly name: string;
  readonly meta: FrameFixtureMeta;
}

export async function readFrameFixtures(): Promise<FrameFixture[]> {
  const names = (await readdir(FIXTURE_DIR))
    .filter(
      (name) =>
        (name.startsWith('frame-') || name === 'button-response.json') &&
        name.endsWith('.json'),
    )
    .sort();

  const fixtures: FrameFixture[] = [];
  for (const name of names) {
    const value: unknown = JSON.parse(
      new TextDecoder().decode(await readCommittedFixture(name)),
    );
    if (isStub(value)) {
      continue;
    }
    fixtures.push({ name, meta: parseFrameFixtureMeta(name, value) });
  }
  return fixtures;
}

export function frameFixtureFormat(meta: FrameFixtureMeta): FrameFormat {
  return frameFormatSchema.parse(meta.headers[HEADERS.format]);
}

export function frameFixtureWindow(
  meta: FrameFixtureMeta,
): FrameWindow | undefined {
  const value = meta.headers[HEADERS.window];
  if (value === undefined) {
    return undefined;
  }
  const parts = value.split(',').map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
    throw new Error(`malformed ${HEADERS.window} header: ${value}`);
  }
  const [x, y, w, h] = parts;
  return { x, y, w, h };
}

export function expectedFrameBodyLength(meta: FrameFixtureMeta): number {
  return frameFixtureFormat(meta) === 'gray2'
    ? GRAY2_BYTES
    : bw1WindowBytes(frameFixtureWindow(meta));
}

async function fullFrameFixture(api: ApiHarness): Promise<GeneratedFixture[]> {
  const response = await api.request('/api/v1/frame', {
    headers: { authorization: `Bearer ${api.devToken}` },
  });
  const frame = await decodeFrameResponse(response);
  if (frame.status !== 200 || frame.format !== 'gray2') {
    throw new Error(
      `GET /api/v1/frame did not return a gray2 frame ` +
        `(status ${frame.status}, format ${frame.format ?? 'none'})`,
    );
  }
  const meta = {
    status: frame.status,
    headers: frameHeaders(frame.headers),
    body: 'frame-full.gray2',
  };
  return [
    jsonFile('frame-full.json', meta),
    { name: 'frame-full.gray2', bytes: frame.body },
  ];
}

async function fastFrameFixture(): Promise<GeneratedFixture[]> {
  const api = await createApiHarness({
    frameInputs: createFakeFrameInputs({
      layout: blockLayout('fast', { x: 0, y: 0, w: PANEL_WIDTH, h: 240 }),
      data: { block: false },
    }),
  });
  try {
    await api.device().getFrame();
    api.frameInputs.set({ data: { block: true } });
    const frame = await api.device().getFrame();
    if (
      frame.status !== 200 ||
      frame.refresh !== 'fast' ||
      frame.format !== 'bw1'
    ) {
      throw new Error(
        `GET /api/v1/frame did not return a fast bw1 frame ` +
          `(status ${frame.status}, refresh ${frame.refresh ?? 'none'}, ` +
          `format ${frame.format ?? 'none'})`,
      );
    }
    const meta = {
      status: frame.status,
      headers: frameHeaders(frame.headers),
      body: 'frame-fast.bw1',
    };
    return [
      jsonFile('frame-fast.json', meta),
      { name: 'frame-fast.bw1', bytes: frame.body },
    ];
  } finally {
    await api.close();
  }
}

async function partialFrameFixture(): Promise<GeneratedFixture[]> {
  const window = { x: 16, y: 8, w: 64, h: 32 };
  const api = await createApiHarness({
    frameInputs: createFakeFrameInputs({
      layout: blockLayout('partial', window),
      data: { block: false },
    }),
  });
  try {
    await api.device().getFrame();
    api.frameInputs.set({ data: { block: true } });
    const frame = await api.device().getFrame();
    if (frame.status !== 200 || frame.refresh !== 'partial') {
      throw new Error(
        `GET /api/v1/frame did not return a partial frame ` +
          `(status ${frame.status}, refresh ${frame.refresh ?? 'none'})`,
      );
    }
    const actual = frame.window;
    if (
      actual === undefined ||
      actual.x !== window.x ||
      actual.y !== window.y ||
      actual.w !== window.w ||
      actual.h !== window.h
    ) {
      throw new Error(
        `the partial window is ${JSON.stringify(actual)}, ` +
          `expected ${JSON.stringify(window)}`,
      );
    }
    const meta = {
      status: frame.status,
      headers: frameHeaders(frame.headers),
      body: 'frame-partial-64x32.bw1',
    };
    return [
      jsonFile('frame-partial-64x32.json', meta),
      { name: 'frame-partial-64x32.bw1', bytes: frame.body },
    ];
  } finally {
    await api.close();
  }
}

async function pairFixtures(api: ApiHarness): Promise<GeneratedFixture[]> {
  const files: GeneratedFixture[] = [
    jsonFile('pair-request.json', PAIR_REQUEST),
  ];

  const pending = await api.pair(PAIR_REQUEST);
  const pendingBody = pairPendingResponseSchema.parse({
    pairingCode: pending.pairingCode,
    expiresS: pending.expiresS,
  });
  if (pending.status !== 202) {
    throw new Error(`expected a 202 pairing code, got ${pending.status}`);
  }
  files.push(
    jsonFile('pair-pending.json', {
      status: 202,
      body: {
        pairingCode: PLACEHOLDER_PAIRING_CODE,
        expiresS: pendingBody.expiresS,
      },
    }),
  );

  const claim = await api.dashboard.claim(pendingBody.pairingCode);
  if (!claim.ok) {
    throw new Error(`could not claim the pairing code: ${claim.reason}`);
  }

  const paired = await api.pair(PAIR_REQUEST);
  const pairedBody = pairPairedResponseSchema.parse({
    deviceId: paired.deviceId,
    token: paired.token,
  });
  if (paired.status !== 200) {
    throw new Error(`expected a paired 200, got ${paired.status}`);
  }
  if (!pairedBody.deviceId.startsWith('device_')) {
    throw new Error(`unexpected device id: ${pairedBody.deviceId}`);
  }
  if (!/^[A-Za-z0-9_-]{43}$/.test(pairedBody.token)) {
    throw new Error('the device token is not a base64url 32-byte value');
  }
  files.push(
    jsonFile('pair-paired.json', {
      status: 200,
      body: {
        deviceId: PLACEHOLDER_DEVICE_ID,
        token: PLACEHOLDER_TOKEN,
      },
    }),
  );

  return files;
}

async function buttonFixtures(api: ApiHarness): Promise<GeneratedFixture[]> {
  const files: GeneratedFixture[] = [
    jsonFile('button-request.json', BUTTON_REQUEST),
  ];

  const frame = await api.device().pressButton(BUTTON_REQUEST.key);
  if (frame.status !== 200 || frame.format !== 'gray2') {
    throw new Error(
      `POST /api/v1/button did not return a gray2 frame ` +
        `(status ${frame.status}, format ${frame.format ?? 'none'})`,
    );
  }
  const meta = {
    status: frame.status,
    headers: frameHeaders(frame.headers),
    body: 'button-response.gray2',
  };
  return [
    ...files,
    jsonFile('button-response.json', meta),
    { name: 'button-response.gray2', bytes: frame.body },
  ];
}

function frameHeaders(headers: Headers): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const name of [
    HEADERS.format,
    HEADERS.refresh,
    HEADERS.window,
    HEADERS.next,
    HEADERS.fw,
  ]) {
    const value = headers.get(name);
    if (value !== null) {
      picked[name] = value;
    }
  }
  return picked;
}

function jsonFile(name: string, value: unknown): GeneratedFixture {
  return {
    name,
    bytes: new TextEncoder().encode(`${JSON.stringify(value, null, 2)}\n`),
  };
}

function isStub(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { stub?: unknown }).stub === true
  );
}

function parseFrameFixtureMeta(
  name: string,
  value: unknown,
): FrameFixtureMeta {
  if (typeof value !== 'object' || value === null) {
    throw new Error(`frame fixture ${name} is not a JSON object`);
  }
  const meta = value as {
    status?: unknown;
    headers?: unknown;
    body?: unknown;
  };
  if (typeof meta.status !== 'number' || !Number.isInteger(meta.status)) {
    throw new Error(`frame fixture ${name} has no integer status`);
  }
  if (typeof meta.body !== 'string' || meta.body.length === 0) {
    throw new Error(`frame fixture ${name} has no body file`);
  }
  if (
    typeof meta.headers !== 'object' ||
    meta.headers === null ||
    Object.values(meta.headers).some((header) => typeof header !== 'string')
  ) {
    throw new Error(`frame fixture ${name} headers must be a string map`);
  }
  return {
    status: meta.status,
    headers: meta.headers as Record<string, string>,
    body: meta.body,
  };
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
