/**
 * Protocol fixture generator (protocol/SPEC.md → Fixtures; spec #1 → Testing
 * Decisions → "Protocol fixtures as the firmware contract").
 *
 * The files under `protocol/fixtures/` are the firmware's byte-exact contract:
 * the frame bodies the server renders and the JSON payloads it exchanges. They
 * are generated from the real server through the seams the tests use — the
 * in-process API harness for the endpoints, including the refresh planner's
 * `fast` and `partial` frames — so the two cannot drift. A test regenerates them
 * in memory and compares byte for byte; regenerate the committed files with:
 *
 *   pnpm generate-fixtures
 *
 * Fixtures that wait on a later ticket are committed as `{ stub: true, todo }`
 * markers and skipped until the feature that produces them exists.
 */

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

/** Where the committed fixtures live: `protocol/fixtures/`. */
export const FIXTURE_DIR = fileURLToPath(
  new URL('../../protocol/fixtures/', import.meta.url),
);

/** True when the fixtures should be (re)written instead of compared. */
export const updateFixtures = ['1', 'true', 'yes'].includes(
  (process.env.UPDATE_FIXTURES ?? '').toLowerCase(),
);

/** One file the generator produces or a stub it marks. */
export interface GeneratedFixture {
  readonly name: string;
  readonly bytes: Uint8Array;
}

/** A fixture that waits on a later ticket: a committed TODO stub, not a body. */
export interface PendingFixture {
  readonly name: string;
  readonly todo: string;
}

/**
 * Fixtures that depend on later tickets. Each is committed as a `stub` marker
 * with a TODO; the drift test skips it until the feature exists. None remain
 * after #17 filled the button fixtures in.
 */
export const PENDING_FIXTURES: readonly PendingFixture[] = [];

/**
 * The example device request paired throughout. Fixed so the fixtures are
 * stable; the server validates it with `pairRequestSchema`.
 */
export const PAIR_REQUEST: PairRequest = pairRequestSchema.parse({
  hwId: 'hw-00aa11bb',
  fw: '0.1.0',
  panel: 'uc8179-800x480',
});

/** An example `POST /status` report from a wake-run-sleep device, valid per `statusSchema`. */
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

/** An example `POST /button` request, validated against the shared schema. */
export const BUTTON_REQUEST: ButtonRequest = buttonRequestSchema.parse({
  key: 'next',
});

/**
 * The server mints these fresh on every pairing request, so the fixture masks
 * them to stable placeholders. Their shapes are still asserted against the
 * shared schemas, so a contract change still fails the drift test.
 */
const PLACEHOLDER_PAIRING_CODE = 'K7PM2Q';
const PLACEHOLDER_DEVICE_ID = 'device_00000000-0000-4000-8000-000000000000';
/** A base64url 32-byte token, as `randomBytes(32).toString('base64url')` gives. */
const PLACEHOLDER_TOKEN = 'A'.repeat(43);

/** Builds every fixture the server can produce today, in memory. */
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

/** Every fixture file the generation command writes: produced bodies and stubs. */
export async function protocolFixtures(
  api: ApiHarness,
): Promise<GeneratedFixture[]> {
  return [...(await buildProtocolFixtures(api)), ...stubFixtureFiles()];
}

/** The committed TODO markers for fixtures that wait on a later ticket. */
export function stubFixtureFiles(): GeneratedFixture[] {
  return PENDING_FIXTURES.map((pending) =>
    jsonFile(pending.name, { stub: true, todo: pending.todo }),
  );
}

/**
 * Compares every generated fixture with its committed file, or writes it when
 * `UPDATE_FIXTURES` is set. Throws a readable, byte-level diff otherwise.
 */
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

/** Reads a committed fixture by name, with a pointer when it is missing. */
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

/** The `{status, headers, body}` metadata of a committed frame fixture. */
export interface FrameFixtureMeta {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

/** A committed frame fixture: its name and parsed metadata (stubs excluded). */
export interface FrameFixture {
  readonly name: string;
  readonly meta: FrameFixtureMeta;
}

/** Every non-stub `frame-*.json` and `button-response.json`, in name order. */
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

/** The format a frame fixture's `X-Paperboy-Format` header declares. */
export function frameFixtureFormat(meta: FrameFixtureMeta): FrameFormat {
  return frameFormatSchema.parse(meta.headers[HEADERS.format]);
}

/** The refresh window a frame fixture declares, if it is a partial frame. */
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

/**
 * The body length a frame fixture's format and window imply: 96,000 bytes for a
 * full `gray2` panel, `w * h / 8` for a `bw1` window (48,000 when there is none).
 */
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

/**
 * The `fast` frame `GET /api/v1/frame` serves after a large change: a whole
 * screen of `bw1`. Generated through the endpoint, so it is the real refresh
 * planner's output rather than the renderer's (#11).
 */
async function fastFrameFixture(): Promise<GeneratedFixture[]> {
  const api = await createApiHarness({
    frameInputs: createFakeFrameInputs({
      layout: blockLayout('fast', { x: 0, y: 0, w: PANEL_WIDTH, h: 240 }),
      data: { block: false },
    }),
  });
  try {
    await api.device().getFrame(); // the first frame is always full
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

/**
 * The `partial` 64x32 window frame `GET /api/v1/frame` serves after a small
 * change, generated through the endpoint (#11). The window carries its header.
 */
async function partialFrameFixture(): Promise<GeneratedFixture[]> {
  const window = { x: 16, y: 8, w: 64, h: 32 };
  const api = await createApiHarness({
    frameInputs: createFakeFrameInputs({
      layout: blockLayout('partial', window),
      data: { block: false },
    }),
  });
  try {
    await api.device().getFrame(); // the first frame is always full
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

/**
 * The button fixtures: the `POST /api/v1/button` request body and the frame the
 * server answers with. Generated through the real endpoint (#17), so the
 * response is the refresh planner's and compositor's real output — a `full`
 * `gray2` frame carrying the device's badge.
 */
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

/** The `X-Paperboy-*` headers of a frame response, in their canonical order. */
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

/** Validates the shape of a committed frame fixture's metadata. */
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
