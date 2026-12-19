import {
  BW1_WHITE,
  FULL_SCREEN,
  GRAY2_BLACK,
  GRAY2_WHITE,
  HEADERS,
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

import {
  createPollLoop,
  describeError,
  ERROR_RETRY_MS,
  type BrowserDeviceTimers,
  type PollLoop,
} from './poll-loop';

export { ERROR_RETRY_MS } from './poll-loop';
export type { BrowserDeviceTimers };

export const PAIR_PATH = '/api/v1/devices/pair';
export const FRAME_PATH = '/api/v1/frame';
function framePollPath(forceFull: boolean): string {
  return forceFull ? `${FRAME_PATH}?full=1` : FRAME_PATH;
}

export const BUTTON_PATH = '/api/v1/button';
export const PAIR_RETRY_MS = 5_000;
export const DEFAULT_NEXT_POLL_SECONDS = 60;

export const NON_FULL_REFRESH_LIMIT = 5;

export function shouldForceFull(nonFullRefreshes: number): boolean {
  return nonFullRefreshes >= NON_FULL_REFRESH_LIMIT;
}

export type BrowserDeviceFetch = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export interface BrowserDeviceStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export const realTimers: BrowserDeviceTimers = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => {
    globalThis.clearTimeout(handle as number);
  },
};

export interface BrowserDeviceStorageKeys {
  readonly token: string;
  readonly deviceId: string;
  readonly etag: string;
}

export type BrowserDevicePhase = 'pairing' | 'ready';

export type BrowserDeviceKey = 'next' | 'mode' | 'full';

export interface BrowserDeviceFrame {
  readonly format: FrameFormat;
  readonly refresh: RefreshKind;
  readonly pixels: Uint8Array;
  readonly window?: FrameWindow;
}

export interface BrowserDeviceState {
  readonly phase: BrowserDevicePhase;
  readonly hwId: string;
  readonly deviceId: string | null;
  readonly pairingCode: string | null;
  readonly pairingExpiresS: number | null;
  readonly frame: BrowserDeviceFrame | null;
  readonly nextPollSeconds: number | null;
  readonly lastError: string | null;
}

export interface BrowserDeviceOptions {
  readonly fetch: BrowserDeviceFetch;
  readonly storage: BrowserDeviceStorage;
  readonly storageKeys: BrowserDeviceStorageKeys;
  readonly timers: BrowserDeviceTimers;
  readonly fw: string;
  readonly hwId?: string;
  readonly resolveHwId?: () => string;
  readonly forgetHwId?: () => void;
}

export interface BrowserDevice {
  start(): Promise<void>;
  stop(): void;
  wake(): Promise<void>;
  pressKey(key: BrowserDeviceKey): Promise<void>;
  reset(): Promise<void>;
  getState(): BrowserDeviceState;
  getServerSnapshot(): BrowserDeviceState;
  subscribe(listener: (state: BrowserDeviceState) => void): () => void;
}

export { memoryStorage } from '../lib/browser-storage';

export function createBrowserDevice(
  options: BrowserDeviceOptions,
): BrowserDevice {
  const { storage, storageKeys: keys, timers, fw } = options;
  const initialHwId = options.hwId ?? '';

  const serverState: BrowserDeviceState = {
    phase: 'pairing',
    hwId: initialHwId,
    deviceId: null,
    pairingCode: null,
    pairingExpiresS: null,
    frame: null,
    nextPollSeconds: null,
    lastError: null,
  };
  let state: BrowserDeviceState = serverState;
  const listeners = new Set<(next: BrowserDeviceState) => void>();
  let pendingFull = false;
  let nonFullRefreshes = 0;

  function publish(patch: Partial<BrowserDeviceState>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener(state);
    }
  }

  async function call(
    method: string,
    path: string,
    init: RequestInit,
  ): Promise<{ response: Response; bytes: Uint8Array }> {
    const response = await options.fetch(path, { ...init, method });
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { response, bytes };
  }

  const loop: PollLoop = createPollLoop({ timers, publish });

  async function requestPairing(): Promise<void> {
    if (!loop.isRunning()) {
      return;
    }
    let response: Response;
    let bytes: Uint8Array;
    try {
      ({ response, bytes } = await call('POST', PAIR_PATH, {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ hwId: state.hwId, fw, panel: PANEL_ID }),
      }));
    } catch (error) {
      loop.retryWith(describeError(error), ERROR_RETRY_MS, requestPairing);
      return;
    }
    if (!loop.isRunning()) {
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
      loop.schedule(PAIR_RETRY_MS, requestPairing);
      return;
    }

    if (response.status === 200) {
      const body = pairPairedResponseSchema.parse(parseJson(bytes));
      storage.set(keys.token, body.token);
      storage.set(keys.deviceId, body.deviceId);
      storage.remove(keys.etag);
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

    loop.retryWith(
      `pairing failed with ${response.status}`,
      ERROR_RETRY_MS,
      requestPairing,
    );
  }

  async function acceptFrame(
    response: Response,
    bytes: Uint8Array,
  ): Promise<void> {
    const frame = decodeFrame(response, bytes, state.frame);
    if (frame.refresh === 'full') {
      pendingFull = false;
    }
    const responseEtag = response.headers.get('etag');
    if (responseEtag === null) {
      storage.remove(keys.etag);
    } else {
      storage.set(keys.etag, responseEtag);
    }
    nonFullRefreshes = frame.refresh === 'full' ? 0 : nonFullRefreshes + 1;
    const next = nextPollSeconds(response);
    publish({
      phase: 'ready',
      frame,
      nextPollSeconds: next,
      lastError: null,
    });
    loop.schedule(next * 1000, pollFrame);
  }

  async function returnToPairing(): Promise<void> {
    pendingFull = false;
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
  }

  async function pollFrame(full = false): Promise<void> {
    if (!loop.isRunning()) {
      return;
    }
    const token = storage.get(keys.token);
    if (token === null) {
      await requestPairing();
      return;
    }

    if (full) {
      pendingFull = true;
    }
    const path = framePollPath(
      pendingFull || shouldForceFull(nonFullRefreshes),
    );

    const etag = state.frame === null ? null : storage.get(keys.etag);
    let response: Response;
    let bytes: Uint8Array;
    try {
      ({ response, bytes } = await call('GET', path, {
        headers: {
          authorization: `Bearer ${token}`,
          ...(etag === null ? {} : { 'if-none-match': etag }),
        },
      }));
    } catch (error) {
      loop.retryWith(describeError(error), ERROR_RETRY_MS, pollFrame);
      return;
    }
    if (!loop.isRunning()) {
      return;
    }

    if (response.status === 200) {
      await acceptFrame(response, bytes);
      return;
    }

    if (response.status === 304) {
      publish({
        phase: 'ready',
        nextPollSeconds: nextPollSeconds(response),
        lastError: null,
      });
      loop.schedule(nextPollSeconds(response) * 1000, pollFrame);
      return;
    }

    if (response.status === 401) {
      await returnToPairing();
      return;
    }

    loop.retryWith(
      `frame poll failed with ${response.status}`,
      ERROR_RETRY_MS,
      pollFrame,
    );
  }

  async function sendButton(key: 'next' | 'mode'): Promise<void> {
    const token = storage.get(keys.token);
    if (token === null) {
      return;
    }

    let response: Response;
    let bytes: Uint8Array;
    try {
      ({ response, bytes } = await call('POST', BUTTON_PATH, {
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ key }),
      }));
    } catch (error) {
      loop.retryWith(describeError(error), ERROR_RETRY_MS, pollFrame);
      return;
    }
    if (!loop.isRunning()) {
      return;
    }

    if (response.status === 200) {
      await acceptFrame(response, bytes);
      return;
    }
    if (response.status === 401) {
      await returnToPairing();
      return;
    }

    loop.retryWith(
      `button press failed with ${response.status}`,
      ERROR_RETRY_MS,
      pollFrame,
    );
  }

  async function pressKey(key: BrowserDeviceKey): Promise<void> {
    if (!loop.isRunning()) {
      return;
    }
    if (key === 'full') {
      if (storage.get(keys.token) === null) {
        return;
      }
      await pollFrame(true);
      return;
    }
    await sendButton(key);
  }

  function wipeCredential(): void {
    storage.remove(keys.token);
    storage.remove(keys.deviceId);
    storage.remove(keys.etag);
  }

  async function start(): Promise<void> {
    if (loop.isRunning()) {
      return;
    }
    loop.start();
    const hwId = options.resolveHwId ? options.resolveHwId() : initialHwId;
    publish({ hwId, deviceId: storage.get(keys.deviceId) });
    await loop.run(() =>
      storage.get(keys.token) === null ? requestPairing() : pollFrame(),
    );
  }

  function stop(): void {
    loop.stop();
  }

  async function wake(): Promise<void> {
    if (!loop.isRunning()) {
      return;
    }
    loop.clearTimer();
    await loop.run(() =>
      storage.get(keys.token) === null ? requestPairing() : pollFrame(),
    );
  }

  async function reset(): Promise<void> {
    pendingFull = false;
    nonFullRefreshes = 0;
    wipeCredential();
    options.forgetHwId?.();
    const hwId = options.resolveHwId ? options.resolveHwId() : state.hwId;
    publish({
      phase: 'pairing',
      hwId,
      deviceId: null,
      pairingCode: null,
      pairingExpiresS: null,
      frame: null,
      nextPollSeconds: null,
      lastError: null,
    });
    if (!loop.isRunning()) {
      return;
    }
    loop.clearTimer();
    await loop.run(() => requestPairing());
  }

  return {
    start,
    stop,
    wake,
    pressKey,
    reset,
    getState: () => state,
    getServerSnapshot: () => serverState,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export function decodeFrame(
  response: Response,
  bytes: Uint8Array,
  previous: BrowserDeviceFrame | null,
): BrowserDeviceFrame {
  const format = frameFormatSchema.parse(response.headers.get(HEADERS.format));
  const refresh = refreshKindSchema.parse(response.headers.get(HEADERS.refresh));
  const window = parseWindow(response.headers.get(HEADERS.window));

  if (format === 'gray2') {
    return { format, refresh, pixels: unpackGray2(bytes) };
  }

  const resolved = resolveWindow(window);
  const bits = unpackBw1(bytes, resolved);
  const pixels =
    resolved === FULL_SCREEN || previous === null
      ? new Uint8Array(PANEL_PIXELS).fill(GRAY2_WHITE)
      : Uint8Array.from(previous.pixels);
  writeWindow(pixels, bits, resolved);
  return { format, refresh, pixels, ...(window ? { window } : {}) };
}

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

export function nextPollSeconds(response: Response): number {
  const value = Number(response.headers.get(HEADERS.next));
  return Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : DEFAULT_NEXT_POLL_SECONDS;
}

function parseJson(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(bytes));
}
