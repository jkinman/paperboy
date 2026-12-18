/**
 * The emulator's device (web/SPEC.md → Device emulator; ticket #7).
 *
 * One browser tab is one device. This module is that device's behaviour behind
 * a small interface, with everything external — the network, storage and time —
 * injected, so it runs unchanged in a browser tab and in a test:
 *
 * - it pairs with the six-character code it shows on its fake panel, re-posting
 *   every 5 s until the owner claims it on the Devices page;
 * - it keeps its token in the tab's storage, so two tabs are two devices and a
 *   reload keeps the same one;
 * - it polls `GET /frame`, decodes `gray2`/`bw1` with the shared `protocol`
 *   codec, follows `X-Paperboy-Next` and handles `304` and `401`;
 * - it logs every call's method, path, status and size.
 *
 * It uses only the public device protocol: the same paths, headers and bodies
 * the firmware uses.
 */

import {
  BW1_WHITE,
  FULL_SCREEN,
  GRAY2_BLACK,
  GRAY2_WHITE,
  HEADERS,
  PANEL_HEIGHT,
  PANEL_ID,
  PANEL_PIXELS,
  PANEL_WIDTH,
  frameFormatSchema,
  pairPairedResponseSchema,
  pairPendingResponseSchema,
  refreshKindSchema,
  resolveWindow,
  unpackBw1,
  unpackGray2,
  type FrameFormat,
  type FrameWindow,
  type RefreshKind,
} from 'protocol';

/** The pairing call's path (protocol v1: every path is under `/api/v1`). */
export const PAIR_PATH = '/api/v1/devices/pair';
/** The frame poll's path. */
export const FRAME_PATH = '/api/v1/frame';
/** The firmware version the emulator reports; like a device it always sends one. */
export const EMULATOR_FW = 'emulator/0.1.0';
/** How long the device waits before re-posting its pairing code, in ms. */
export const PAIR_RETRY_MS = 5_000;
/** Seconds until the next poll when the server sends no `X-Paperboy-Next`. */
export const DEFAULT_NEXT_POLL_SECONDS = 60;
/** How long to wait after a failed call before trying again, in ms. */
export const ERROR_RETRY_MS = 60_000;
/** The most recent calls the request log keeps. */
const MAX_LOG_ENTRIES = 100;

/** The tab's session keys. */
const TOKEN_KEY = 'paperboy.emulator.token';
const DEVICE_ID_KEY = 'paperboy.emulator.deviceId';
const HW_ID_KEY = 'paperboy.emulator.hwId';
const ETAG_KEY = 'paperboy.emulator.etag';

/** The tab's request, as the browser makes it (`fetch`'s first two arguments). */
export type EmulatorFetch = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

/** Per-tab key/value storage: `sessionStorage` in a browser. */
export interface EmulatorStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/**
 * A tab's timers; the browser's `setTimeout` outside tests. The callback may
 * return its promise, which a browser ignores and a test can await.
 */
export interface EmulatorTimers {
  setTimeout(callback: () => void | Promise<void>, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** The real timers, for the browser. */
export const realTimers: EmulatorTimers = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => {
    globalThis.clearTimeout(handle as number);
  },
};

/** One call the tab made, as the request log shows it. */
export interface RequestLogEntry {
  readonly method: string;
  /** The path, with its query string when there is one, e.g. `/frame?full=1`. */
  readonly path: string;
  readonly status: number;
  /** The size of the response body, in bytes. */
  readonly bytes: number;
}

/** `pairing` until the token is collected, then `ready`. */
export type EmulatorPhase = 'pairing' | 'ready';

/** A decoded frame: the panel's pixels, however the server sent them. */
export interface EmulatorFrame {
  readonly format: FrameFormat;
  readonly refresh: RefreshKind;
  /** Full-panel 4-gray levels, 0..3, row-major from the top-left. */
  readonly pixels: Uint8Array;
  /** The rectangle a partial frame covered, when there was one. */
  readonly window?: FrameWindow;
}

/** Everything the fake panel and the request log render. */
export interface EmulatorState {
  readonly phase: EmulatorPhase;
  /** This tab's hardware id: unique per tab, so two tabs are two devices. */
  readonly hwId: string;
  readonly deviceId: string | null;
  readonly pairingCode: string | null;
  readonly pairingExpiresS: number | null;
  readonly frame: EmulatorFrame | null;
  /** Seconds until the next poll, from `X-Paperboy-Next`. */
  readonly nextPollSeconds: number | null;
  /** Every call, newest first. */
  readonly log: readonly RequestLogEntry[];
  readonly lastError: string | null;
}

export interface EmulatorOptions {
  /** The tab's `fetch`: the browser's, or the in-process routes in a test. */
  readonly fetch: EmulatorFetch;
  /** The tab's storage. */
  readonly storage: EmulatorStorage;
  readonly timers?: EmulatorTimers;
  /** A fixed hardware id, for a test that wants a known unit. */
  readonly hwId?: string;
  /** Overrides the firmware version the emulator reports. */
  readonly fw?: string;
}

/** The browser device the emulator panel drives. */
export interface Emulator {
  /** Begins pairing, or polling when the tab already has a token. */
  start(): Promise<void>;
  /** Stops the poll loop; `start` begins it again. */
  stop(): void;
  getState(): EmulatorState;
  /** Calls `listener` on every state change; returns an unsubscribe. */
  subscribe(listener: (state: EmulatorState) => void): () => void;
}

/** An in-memory `EmulatorStorage`: one per tab in tests, and the fallback. */
export function memoryStorage(): EmulatorStorage {
  const values = new Map<string, string>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => {
      values.set(key, value);
    },
    remove: (key) => {
      values.delete(key);
    },
  };
}

/**
 * The tab's storage: `sessionStorage`, which browsers scope to one tab, so two
 * open tabs are two devices. Where storage is unavailable (server rendering,
 * private mode) the state falls back to memory and lives only as long as the
 * page.
 */
export function tabStorage(): EmulatorStorage {
  if (typeof window === 'undefined') {
    return memoryStorage();
  }
  try {
    const storage = window.sessionStorage;
    storage.getItem(TOKEN_KEY);
    return {
      get: (key) => storage.getItem(key),
      set: (key, value) => storage.setItem(key, value),
      remove: (key) => storage.removeItem(key),
    };
  } catch {
    return memoryStorage();
  }
}

/** Creates one tab's device. */
export function createEmulator(options: EmulatorOptions): Emulator {
  const { storage } = options;
  const timers = options.timers ?? realTimers;
  const fw = options.fw ?? EMULATOR_FW;
  const hwId = readHwId();

  let state: EmulatorState = {
    phase: 'pairing',
    hwId,
    deviceId: storage.get(DEVICE_ID_KEY),
    pairingCode: null,
    pairingExpiresS: null,
    frame: null,
    nextPollSeconds: null,
    log: [],
    lastError: null,
  };
  const listeners = new Set<(next: EmulatorState) => void>();
  let running = false;
  let timer: unknown = null;

  function readHwId(): string {
    const stored = storage.get(HW_ID_KEY);
    if (stored !== null) {
      return stored;
    }
    const created = options.hwId ?? `emu-${randomId()}`;
    storage.set(HW_ID_KEY, created);
    return created;
  }

  function publish(patch: Partial<EmulatorState>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener(state);
    }
  }

  /** Makes one call, logging it, and returns the response with its bytes. */
  async function call(
    method: string,
    path: string,
    init: RequestInit,
  ): Promise<{ response: Response; bytes: Uint8Array }> {
    const response = await options.fetch(path, { ...init, method });
    const bytes = new Uint8Array(await response.arrayBuffer());
    publish({
      log: [
        { method, path, status: response.status, bytes: bytes.length },
        ...state.log,
      ].slice(0, MAX_LOG_ENTRIES),
    });
    return { response, bytes };
  }

  /** Runs `next` after `delayMs`, unless the tab has been stopped. */
  function schedule(delayMs: number, next: () => Promise<void>): void {
    if (!running) {
      return;
    }
    clearTimer();
    timer = timers.setTimeout(() => {
      timer = null;
      return run(next);
    }, delayMs);
  }

  function clearTimer(): void {
    if (timer !== null) {
      timers.clearTimeout(timer);
      timer = null;
    }
  }

  /** Runs `next`, recording any failure and arranging another try. */
  async function run(next: () => Promise<void>): Promise<void> {
    try {
      await next();
    } catch (error) {
      retryWith(describeError(error), ERROR_RETRY_MS, next);
    }
  }

  /** Reports a failed call and tries again later. */
  function retryWith(
    message: string,
    delayMs: number,
    next: () => Promise<void>,
  ): void {
    publish({ lastError: message });
    schedule(delayMs, next);
  }

  /** Posts the pairing request and handles whichever answer comes back. */
  async function requestPairing(): Promise<void> {
    if (!running) {
      return;
    }
    const { response, bytes } = await call('POST', PAIR_PATH, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hwId, fw, panel: PANEL_ID }),
    });
    if (!running) {
      return;
    }

    if (response.status === 202) {
      const body = pairPendingResponseSchema.parse(parseJson(bytes));
      publish({
        phase: 'pairing',
        pairingCode: body.pairingCode,
        pairingExpiresS: body.expiresS,
        deviceId: null,
        frame: null,
        nextPollSeconds: null,
        lastError: null,
      });
      schedule(PAIR_RETRY_MS, requestPairing);
      return;
    }

    if (response.status === 200) {
      const body = pairPairedResponseSchema.parse(parseJson(bytes));
      storage.set(TOKEN_KEY, body.token);
      storage.set(DEVICE_ID_KEY, body.deviceId);
      storage.remove(ETAG_KEY);
      publish({
        phase: 'ready',
        pairingCode: null,
        pairingExpiresS: null,
        deviceId: body.deviceId,
        lastError: null,
      });
      await pollFrame();
      return;
    }

    retryWith(
      `pairing failed with ${response.status}`,
      ERROR_RETRY_MS,
      requestPairing,
    );
  }

  /** Polls `GET /frame` and handles the frame, `304` or `401` it answers with. */
  async function pollFrame(): Promise<void> {
    if (!running) {
      return;
    }
    const token = storage.get(TOKEN_KEY);
    if (token === null) {
      await requestPairing();
      return;
    }

    const etag = storage.get(ETAG_KEY);
    const { response, bytes } = await call('GET', FRAME_PATH, {
      headers: {
        authorization: `Bearer ${token}`,
        ...(etag === null ? {} : { 'if-none-match': etag }),
      },
    });
    if (!running) {
      return;
    }

    if (response.status === 200) {
      const frame = decodeFrame(response, bytes, state.frame);
      const responseEtag = response.headers.get('etag');
      if (responseEtag === null) {
        storage.remove(ETAG_KEY);
      } else {
        storage.set(ETAG_KEY, responseEtag);
      }
      const next = nextPollSeconds(response);
      publish({ phase: 'ready', frame, nextPollSeconds: next, lastError: null });
      schedule(next * 1000, pollFrame);
      return;
    }

    // Nothing changed: the panel keeps what it has, and the server still says
    // when to come back.
    if (response.status === 304) {
      const next = nextPollSeconds(response);
      publish({ phase: 'ready', nextPollSeconds: next, lastError: null });
      schedule(next * 1000, pollFrame);
      return;
    }

    // The device was removed in the dashboard: forget the token and pair again.
    if (response.status === 401) {
      wipeCredential();
      publish({
        phase: 'pairing',
        deviceId: null,
        pairingCode: null,
        pairingExpiresS: null,
        frame: null,
        nextPollSeconds: null,
      });
      await requestPairing();
      return;
    }

    retryWith(
      `frame poll failed with ${response.status}`,
      ERROR_RETRY_MS,
      pollFrame,
    );
  }

  function wipeCredential(): void {
    storage.remove(TOKEN_KEY);
    storage.remove(DEVICE_ID_KEY);
    storage.remove(ETAG_KEY);
  }

  async function start(): Promise<void> {
    if (running) {
      return;
    }
    running = true;
    await run(() =>
      storage.get(TOKEN_KEY) === null ? requestPairing() : pollFrame(),
    );
  }

  function stop(): void {
    running = false;
    clearTimer();
  }

  return {
    start,
    stop,
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Decodes a `200` frame body into full-panel pixels using the shared codec. */
function decodeFrame(
  response: Response,
  bytes: Uint8Array,
  previous: EmulatorFrame | null,
): EmulatorFrame {
  const format = frameFormatSchema.parse(response.headers.get(HEADERS.format));
  const refresh = refreshKindSchema.parse(response.headers.get(HEADERS.refresh));
  const window = parseWindow(response.headers.get(HEADERS.window));

  if (format === 'gray2') {
    // `gray2` is always the full panel, in 4 levels.
    return { format, refresh, pixels: unpackGray2(bytes) };
  }

  // `bw1`: a full screen, or a window laid over the pixels already on the panel.
  const resolved = resolveWindow(window);
  const bits = unpackBw1(bytes, resolved);
  const pixels =
    resolved === FULL_SCREEN || previous === null
      ? new Uint8Array(PANEL_PIXELS).fill(GRAY2_WHITE)
      : Uint8Array.from(previous.pixels);
  writeWindow(pixels, bits, resolved);
  return { format, refresh, pixels, ...(window ? { window } : {}) };
}

/** Writes one `bw1` window's bits onto the panel as black or white levels. */
function writeWindow(
  pixels: Uint8Array,
  bits: Uint8Array,
  window: FrameWindow,
): void {
  for (let row = 0; row < window.h; row += 1) {
    for (let column = 0; column < window.w; column += 1) {
      const level =
        bits[row * window.w + column] === BW1_WHITE ? GRAY2_WHITE : GRAY2_BLACK;
      pixels[(window.y + row) * PANEL_WIDTH + window.x + column] = level;
    }
  }
}

/** The `x,y,w,h` of `X-Paperboy-Window`, when the server sent one. */
function parseWindow(value: string | null): FrameWindow | undefined {
  if (value === null) {
    return undefined;
  }
  const parts = value.split(',').map((part) => Number(part.trim()));
  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
    return undefined;
  }
  const [x, y, w, h] = parts as [number, number, number, number];
  return { x, y, w, h };
}

/** Seconds until the next poll, from `X-Paperboy-Next`. */
function nextPollSeconds(response: Response): number {
  const value = Number(response.headers.get(HEADERS.next));
  return Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : DEFAULT_NEXT_POLL_SECONDS;
}

/** Parses a JSON response body. */
function parseJson(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(bytes));
}

/**
 * A random id for this tab's hardware id. `crypto.randomUUID` is missing in a
 * non-secure context — the emulator run from a phone over a plain http LAN
 * address — so fall back to a plain random string; a browser need not be
 * cryptographic here.
 */
function randomId(): string {
  return globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 12);
}

/** A one-line description of an unknown thrown value. */
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
