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
  statusSchema,
  unpackBw1,
  unpackGray2,
  type FrameFormat,
  type FrameWindow,
  type RefreshCounts,
  type RefreshKind,
  type Status,
} from 'protocol';

import {
  backoffSeconds,
  createPollLoop,
  describeError,
  ERROR_RETRY_MS,
  OFFLINE_BADGE_AFTER_FAILURES,
  OFFLINE_BACKOFF_SECONDS,
  type BrowserDeviceTimers,
} from './poll-loop';

export {
  backoffSeconds,
  describeError,
  ERROR_RETRY_MS,
  OFFLINE_BACKOFF_SECONDS,
  OFFLINE_BADGE_AFTER_FAILURES,
};
export type { BrowserDeviceTimers };

export const PAIR_PATH = '/api/v1/devices/pair';
export const FRAME_PATH = '/api/v1/frame';
function framePollPath(forceFull: boolean): string {
  return forceFull ? `${FRAME_PATH}?full=1` : FRAME_PATH;
}

export const STATUS_PATH = '/api/v1/status';
export const BUTTON_PATH = '/api/v1/button';
export const FACTORY_RESET_HOLD_MS = 10_000;
export const PAIR_RETRY_MS = 5_000;
export const DEFAULT_NEXT_POLL_SECONDS = 60;
export const STATUS_REPORT_INTERVAL_MS = 15 * 60 * 1000;
export const EMULATED_AWAKE_MS = 4_200;
export const EMULATED_RSSI = -55;
export const EMULATED_HEAP_FREE = 184_320;
export const DEFAULT_BATTERY_MV = 4_000;
const MAX_LOG_ENTRIES = 100;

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

export interface BrowserDeviceConnectionOptions {
  readonly fetch: BrowserDeviceFetch;
  readonly storage: BrowserDeviceStorage;
  readonly timers?: BrowserDeviceTimers;
}

export interface BrowserDeviceStorageKeys {
  readonly token: string;
  readonly deviceId: string;
  readonly etag: string;
}

export interface RequestLogEntry {
  readonly method: string;
  readonly path: string;
  readonly status: number;
  readonly bytes: number;
  readonly retryInSeconds?: number;
  readonly note?: string;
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
  readonly log: readonly RequestLogEntry[];
  readonly lastError: string | null;
  readonly offline: boolean;
  readonly offlineBadge: boolean;
  readonly failedAttempts: number;
  readonly wakes: number;
  readonly refreshCounts: RefreshCounts;
  readonly nonFullRefreshes: number;
  readonly batteryMv: number;
  readonly speed: number;
}

export interface BrowserDeviceOptions
  extends Omit<BrowserDeviceConnectionOptions, 'timers'> {
  readonly storageKeys: BrowserDeviceStorageKeys;
  readonly timers: BrowserDeviceTimers;
  readonly fw: string;
  readonly hwId?: string;
  readonly resolveHwId?: () => string;
  readonly reportBattery?: boolean;
  readonly batteryMv?: number;
  readonly offline?: boolean;
  readonly speed?: number;
}

export interface BrowserDevice {
  start(): Promise<void>;
  stop(): void;
  wake(): Promise<void>;
  setOffline(offline: boolean): Promise<void>;
  setBatteryMv(millivolts: number): void;
  setSpeed(speed: number): void;
  pressKey(key: BrowserDeviceKey): Promise<void>;
  factoryReset(): Promise<void>;
  getState(): BrowserDeviceState;
  getServerSnapshot(): BrowserDeviceState;
  subscribe(listener: (state: BrowserDeviceState) => void): () => void;
}

export { memoryStorage } from '../lib/browser-storage';

export function normaliseSpeed(speed: number): number {
  return Number.isFinite(speed) && speed > 0 ? speed : 1;
}

export function createBrowserDevice(
  options: BrowserDeviceOptions,
): BrowserDevice {
  const { storage, storageKeys: keys, timers, fw } = options;
  const reportBattery = options.reportBattery ?? true;
  const initialHwId = options.hwId ?? '';

  const serverState: BrowserDeviceState = {
    phase: 'pairing',
    hwId: initialHwId,
    deviceId: null,
    pairingCode: null,
    pairingExpiresS: null,
    frame: null,
    nextPollSeconds: null,
    log: [],
    lastError: null,
    offline: options.offline ?? false,
    offlineBadge: false,
    failedAttempts: 0,
    wakes: 0,
    refreshCounts: { full: 0, fast: 0, partial: 0 },
    nonFullRefreshes: 0,
    batteryMv: options.batteryMv ?? DEFAULT_BATTERY_MV,
    speed: normaliseSpeed(options.speed ?? 1),
  };
  let state: BrowserDeviceState = serverState;
  const listeners = new Set<(next: BrowserDeviceState) => void>();
  let lastStatusMs = 0;
  let pendingFull = false;

  function publish(patch: Partial<BrowserDeviceState>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener(state);
    }
  }

  function logEntry(entry: RequestLogEntry): void {
    publish({ log: [entry, ...state.log].slice(0, MAX_LOG_ENTRIES) });
  }

  async function call(
    method: string,
    path: string,
    init: RequestInit,
  ): Promise<{ response: Response; bytes: Uint8Array }> {
    let response: Response;
    try {
      response = await options.fetch(path, { ...init, method });
    } catch (error) {
      logEntry({ method, path, status: 0, bytes: 0, note: 'network error' });
      throw error;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    logEntry({ method, path, status: response.status, bytes: bytes.length });
    return { response, bytes };
  }

  const loop = createPollLoop({
    timers,
    getState: () => state,
    publish,
    speed: () => state.speed,
    onRetry: markRetry,
    onFailure: (message) => reportStatus(message),
  });

  function markRetry(retryInSeconds: number): void {
    if (state.log.length === 0) {
      return;
    }
    const [latest, ...rest] = state.log;
    publish({ log: [{ ...latest, retryInSeconds }, ...rest] });
  }

  async function offlineAttempt(
    method: string,
    path: string,
    next: () => Promise<void>,
  ): Promise<void> {
    const retryInSeconds = backoffSeconds(loop.noteFailure());
    logEntry({ method, path, status: 0, bytes: 0, retryInSeconds, note: 'offline' });
    loop.schedule(retryInSeconds * 1000, next);
  }

  function buildStatus(error: string | null): Status {
    return statusSchema.parse({
      fw,
      awakeMs: EMULATED_AWAKE_MS,
      wakes: state.wakes,
      resetReason: state.wakes <= 1 ? 'power-on' : 'deep-sleep',
      rssi: EMULATED_RSSI,
      heapFree: EMULATED_HEAP_FREE,
      refreshCounts: state.refreshCounts,
      ...(reportBattery ? { batteryMv: state.batteryMv } : {}),
      ...(error === null ? {} : { lastError: error }),
    });
  }

  async function reportStatus(error: string | null): Promise<void> {
    const token = storage.get(keys.token);
    if (token === null || state.offline) {
      return;
    }
    try {
      await call('POST', STATUS_PATH, {
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(buildStatus(error ?? state.lastError)),
      });
      lastStatusMs = loop.elapsedMs();
    } catch (reportError) {
      publish({ lastError: describeError(reportError) });
    }
  }

  async function reportStatusIfDue(): Promise<void> {
    if (loop.elapsedMs() - lastStatusMs < STATUS_REPORT_INTERVAL_MS) {
      return;
    }
    await reportStatus(state.lastError);
  }

  function countRefresh(kind: RefreshKind): RefreshCounts {
    return {
      ...state.refreshCounts,
      [kind]: state.refreshCounts[kind] + 1,
    };
  }

  async function requestPairing(): Promise<void> {
    if (!loop.isRunning()) {
      return;
    }
    if (state.offline) {
      await offlineAttempt('POST', PAIR_PATH, requestPairing);
      return;
    }
    const { response, bytes } = await call('POST', PAIR_PATH, {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ hwId: state.hwId, fw, panel: PANEL_ID }),
    });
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
    loop.noteSuccess();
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
    const next = nextPollSeconds(response);
    publish({
      phase: 'ready',
      frame,
      nextPollSeconds: next,
      lastError: null,
      refreshCounts: countRefresh(frame.refresh),
      nonFullRefreshes:
        frame.refresh === 'full' ? 0 : state.nonFullRefreshes + 1,
    });
    await reportStatusIfDue();
    loop.schedule(next * 1000, pollFrame);
  }

  async function returnToPairing(): Promise<void> {
    loop.noteSuccess();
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
      pendingFull || shouldForceFull(state.nonFullRefreshes),
    );

    if (state.offline) {
      await offlineAttempt('GET', path, pollFrame);
      return;
    }

    publish({ wakes: state.wakes + 1 });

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
      await loop.pollFailed(describeError(error), pollFrame);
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
      loop.noteSuccess();
      const next = nextPollSeconds(response);
      publish({ phase: 'ready', nextPollSeconds: next, lastError: null });
      await reportStatusIfDue();
      loop.schedule(next * 1000, pollFrame);
      return;
    }

    if (response.status === 401) {
      await returnToPairing();
      return;
    }

    await loop.pollFailed(`frame poll failed with ${response.status}`, pollFrame);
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
      await loop.pollFailed(describeError(error), pollFrame);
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

    await loop.pollFailed(`button press failed with ${response.status}`, pollFrame);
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
    if (state.offline || state.failedAttempts >= OFFLINE_BADGE_AFTER_FAILURES) {
      return;
    }
    await sendButton(key);
  }

  async function factoryReset(): Promise<void> {
    pendingFull = false;
    wipeCredential();
    publish({
      phase: 'pairing',
      deviceId: null,
      pairingCode: null,
      pairingExpiresS: null,
      frame: null,
      nextPollSeconds: null,
      failedAttempts: 0,
      offlineBadge: false,
    });
    if (!loop.isRunning()) {
      return;
    }
    loop.clearTimer();
    await loop.run(() => requestPairing());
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

  async function setOffline(offline: boolean): Promise<void> {
    if (state.offline === offline) {
      return;
    }
    publish({ offline });
    if (!loop.isRunning()) {
      return;
    }
    loop.clearTimer();
    await loop.run(() =>
      storage.get(keys.token) === null ? requestPairing() : pollFrame(),
    );
  }

  function setBatteryMv(millivolts: number): void {
    const batteryMv = Math.max(0, Math.round(millivolts));
    if (batteryMv === state.batteryMv) {
      return;
    }
    publish({ batteryMv });
  }

  function setSpeed(speed: number): void {
    const next = normaliseSpeed(speed);
    if (next === state.speed) {
      return;
    }
    publish({ speed: next });
  }

  return {
    start,
    stop,
    wake,
    setOffline,
    setBatteryMv,
    setSpeed,
    pressKey,
    factoryReset,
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
