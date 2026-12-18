/**
 * The emulator's device (web/SPEC.md → Device emulator; tickets #7 and #15).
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
 * - it reports its status like firmware, `POST /status` every 15 minutes and at
 *   the end of any wake that hit an error (protocol/SPEC.md → Status body);
 * - it has the panel's keys: Key1 (`next`) and Key2 (`mode`) post to the server
 *   and draw the frame it returns, Key3's short press asks for a full frame and
 *   Key3 held factory-resets the tab (#17). While offline, Key1 and Key2 do
 *   nothing but Key3 still works (protocol/SPEC.md → Offline behaviour);
 * - it has an **offline toggle**: while offline it keeps its last frame, makes
 *   no requests, retries with the protocol's backoff (60 s, then 2 m and 5 m,
 *   up to 5 m) and, after 3 consecutive failures, draws the offline badge over
 *   the frame it kept — a local partial refresh, as the device does;
 * - it can be sped up, so a manual tester does not wait 15 minutes for a report;
 * - it enforces panel health: after 5 non-full refreshes the next poll asks for
 *   a full frame with `GET /frame?full=1` ({@link shouldForceFull}), and it logs
 *   every call's method, path, status and size.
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
  statusSchema,
  unpackBw1,
  unpackGray2,
  type FrameFormat,
  type FrameWindow,
  type RefreshCounts,
  type RefreshKind,
  type Status,
} from 'protocol';

import { shouldForceFull } from './refresh';

/** The pairing call's path (protocol v1: every path is under `/api/v1`). */
export const PAIR_PATH = '/api/v1/devices/pair';
/** The frame poll's path. */
export const FRAME_PATH = '/api/v1/frame';
/**
 * The frame poll's path for a device: `?full=1` once {@link shouldForceFull},
 * so the server hands back a full `gray2` frame (protocol/SPEC.md → Refresh
 * policy). The request log then shows the rule in action.
 */
function framePollPath(nonFullRefreshes: number): string {
  return shouldForceFull(nonFullRefreshes)
    ? `${FRAME_PATH}?full=1`
    : FRAME_PATH;
}

/** The status report's path. */
export const STATUS_PATH = '/api/v1/status';
/** The button press path (`next`/`mode`). */
export const BUTTON_PATH = '/api/v1/button';
/**
 * How long Key3 is held before it factory-resets the tab, in ms
 * (protocol/SPEC.md → Buttons: Key3 held 10 s wipes everything and reprovisions).
 */
export const FACTORY_RESET_HOLD_MS = 10_000;
/** The firmware version the emulator reports; like a device it always sends one. */
export const EMULATOR_FW = 'emulator/0.1.0';
/** How long the device waits before re-posting its pairing code, in ms. */
export const PAIR_RETRY_MS = 5_000;
/** Seconds until the next poll when the server sends no `X-Paperboy-Next`. */
export const DEFAULT_NEXT_POLL_SECONDS = 60;
/** How long to wait after a failed call before trying again, in ms. */
export const ERROR_RETRY_MS = 60_000;
/** How often a healthy device reports its status (protocol v1: 15 minutes). */
export const STATUS_REPORT_INTERVAL_MS = 15 * 60 * 1000;
/** The retry delays after failed attempts while unreachable, in seconds. */
export const OFFLINE_BACKOFF_SECONDS = [60, 120, 300] as const;
/** Consecutive failures before the device draws its offline badge. */
export const OFFLINE_BADGE_AFTER_FAILURES = 3;
/** A plausible `awakeMs` for the emulated device. */
export const EMULATED_AWAKE_MS = 4_200;
/** A plausible Wi-Fi signal, in dBm. */
export const EMULATED_RSSI = -55;
/** A plausible free heap, in bytes. */
export const EMULATED_HEAP_FREE = 184_320;
/** The battery voltage the emulator reports until it is set, in millivolts. */
export const DEFAULT_BATTERY_MV = 4_000;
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
  /**
   * The backoff before the next attempt, in seconds, on a failed attempt. This
   * is what shows the offline schedule in the log.
   */
  readonly retryInSeconds?: number;
  /** A short note when there was no HTTP status, e.g. `offline`. */
  readonly note?: string;
}

/** `pairing` until the token is collected, then `ready`. */
export type EmulatorPhase = 'pairing' | 'ready';

/**
 * A panel key the emulator can press. `next` and `mode` are the server-side
 * buttons (Key1 and Key2); `full` is Key3's short press, which is local.
 */
export type EmulatorKey = 'next' | 'mode' | 'full';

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
  /** Whether the tab is simulating a disconnected network. */
  readonly offline: boolean;
  /** Drawn over the retained frame after 3 consecutive failed attempts. */
  readonly offlineBadge: boolean;
  /** Consecutive failed attempts; zero once a call succeeds. */
  readonly failedAttempts: number;
  /** Poll wakes since the tab started, reported as `wakes`. */
  readonly wakes: number;
  /** Refreshes drawn, by kind, reported as `refreshCounts`. */
  readonly refreshCounts: RefreshCounts;
  /**
   * Refreshes drawn since the last full. At {@link NON_FULL_REFRESH_LIMIT} the
   * next poll asks for a full (`GET /frame?full=1`).
   */
  readonly nonFullRefreshes: number;
  /** The fake battery voltage the tab reports, in millivolts. */
  readonly batteryMv: number;
  /** How much faster than real time the tab runs, for manual testing. */
  readonly speed: number;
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
  /** Starts with the network already simulated as down. */
  readonly offline?: boolean;
  /** The fake battery voltage to report, in millivolts. */
  readonly batteryMv?: number;
  /** Runs the tab's clock this many times faster than real time (default 1). */
  readonly speed?: number;
}

/** The browser device the emulator panel drives. */
export interface Emulator {
  /** Begins pairing, or polling when the tab already has a token. */
  start(): Promise<void>;
  /** Stops the poll loop; `start` begins it again. */
  stop(): void;
  /**
   * Turns the simulated network off or on. Going offline fails the next poll at
   * once and starts the backoff; coming back online polls again, which clears
   * the badge.
   */
  setOffline(offline: boolean): Promise<void>;
  /** Sets the fake battery voltage the status report carries. */
  setBatteryMv(millivolts: number): void;
  /** Runs the tab's clock `speed` times faster than real time. */
  setSpeed(speed: number): void;
  /**
   * Presses a panel key (web/SPEC.md → Device emulator → buttons). `next` and
   * `mode` post to the server and draw the frame it returns; while the network
   * is down (or after three consecutive failures) they do nothing. `full` is
   * Key3's short press: it always works and asks for a full gray frame.
   */
  pressKey(key: EmulatorKey): Promise<void>;
  /**
   * Key3 held: factory-resets the tab. It forgets its Wi-Fi, server and token
   * and returns to pairing. It works even while offline.
   */
  factoryReset(): Promise<void>;
  getState(): EmulatorState;
  /**
   * The deterministic state before {@link start}: what a server render shows.
   * `useSyncExternalStore` takes it as its `getServerSnapshot`, so the server
   * render and the first client render agree; it reads no storage and carries
   * no browser-only hardware id.
   */
  getServerSnapshot(): EmulatorState;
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

/** The backoff before the attempt after `failures` consecutive failures. */
function backoffSeconds(failures: number): number {
  const index = Math.min(
    Math.max(failures - 1, 0),
    OFFLINE_BACKOFF_SECONDS.length - 1,
  );
  return OFFLINE_BACKOFF_SECONDS[index];
}

/** A positive, finite speed, or the real-time default. */
function normaliseSpeed(speed: number): number {
  return Number.isFinite(speed) && speed > 0 ? speed : 1;
}

/** Creates one tab's device. */
export function createEmulator(options: EmulatorOptions): Emulator {
  const { storage } = options;
  const timers = options.timers ?? realTimers;
  const fw = options.fw ?? EMULATOR_FW;
  /**
   * This tab's hardware id, resolved when the tab starts (see {@link start}).
   * It is left unset here — not read from storage, and not generated — so the
   * state a render builds, and the server snapshot that goes with it, hold no
   * browser-only value.
   */
  let hwId = options.hwId ?? '';

  /**
   * The state before the tab starts: what a server render shows, and what the
   * first client render during hydration must match. It reads no storage and
   * generates no id — the device's hardware id and its stored device id come
   * from the browser, which the server does not have, so they would disagree
   * between the two renders. {@link start} fills in the real values after
   * mount, once the effect runs.
   */
  const serverState: EmulatorState = {
    phase: 'pairing',
    hwId,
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
  let state: EmulatorState = serverState;
  const listeners = new Set<(next: EmulatorState) => void>();
  let running = false;
  let timer: unknown = null;
  /**
   * The device's own clock, in milliseconds. It advances as the device sleeps,
   * so "every 15 minutes" stays 15 of the device's minutes however fast the tab
   * is being run.
   */
  let deviceMs = 0;
  /** When the last status report went out, on the device's clock. */
  let lastStatusMs = 0;

  function readHwId(): string {
    const stored = storage.get(HW_ID_KEY);
    if (stored !== null) {
      hwId = stored;
      return stored;
    }
    const created = options.hwId ?? `emu-${randomId()}`;
    storage.set(HW_ID_KEY, created);
    hwId = created;
    return created;
  }

  function publish(patch: Partial<EmulatorState>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener(state);
    }
  }

  /** Adds one entry to the request log, newest first. */
  function logEntry(entry: RequestLogEntry): void {
    publish({ log: [entry, ...state.log].slice(0, MAX_LOG_ENTRIES) });
  }

  /** Makes one call, logging it, and returns the response with its bytes. */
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

  /** Runs `next` after `delayMs` of the device's time, unless stopped. */
  function schedule(delayMs: number, next: () => Promise<void>): void {
    if (!running) {
      return;
    }
    clearTimer();
    deviceMs += delayMs;
    // Run the tab's clock fast for manual testing; the device still thinks in
    // its own (unscaled) milliseconds.
    const realDelayMs = Math.max(0, Math.round(delayMs / state.speed));
    timer = timers.setTimeout(() => {
      timer = null;
      return run(next);
    }, realDelayMs);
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

  /** Counts a failed attempt and shows the badge once three have passed. */
  function noteFailure(): number {
    const failedAttempts = state.failedAttempts + 1;
    publish({
      failedAttempts,
      offlineBadge: failedAttempts >= OFFLINE_BADGE_AFTER_FAILURES,
    });
    return failedAttempts;
  }

  /** A successful call clears the failure streak and the badge. */
  function noteSuccess(): void {
    if (state.failedAttempts === 0 && !state.offlineBadge) {
      return;
    }
    publish({ failedAttempts: 0, offlineBadge: false });
  }

  /** Annotates the newest log entry with the backoff it is being retried after. */
  function markRetry(retryInSeconds: number): void {
    if (state.log.length === 0) {
      return;
    }
    const [latest, ...rest] = state.log;
    publish({ log: [{ ...latest, retryInSeconds }, ...rest] });
  }

  /** A simulated failed attempt: no request, logged with its backoff. */
  async function offlineAttempt(
    method: string,
    path: string,
    next: () => Promise<void>,
  ): Promise<void> {
    const retryInSeconds = backoffSeconds(noteFailure());
    logEntry({ method, path, status: 0, bytes: 0, retryInSeconds, note: 'offline' });
    schedule(retryInSeconds * 1000, next);
  }

  /** Handles a real failed attempt: report it, then back off. */
  async function pollFailed(
    message: string,
    next: () => Promise<void>,
  ): Promise<void> {
    const retryInSeconds = backoffSeconds(noteFailure());
    markRetry(retryInSeconds);
    publish({ lastError: message });
    // At the end of a wake that hit an error, the device reports it.
    await reportStatus(message);
    schedule(retryInSeconds * 1000, next);
  }

  /** The status body, validated against the shared protocol schema. */
  function buildStatus(error: string | null): Status {
    return statusSchema.parse({
      fw,
      awakeMs: EMULATED_AWAKE_MS,
      wakes: state.wakes,
      resetReason: state.wakes <= 1 ? 'power-on' : 'deep-sleep',
      rssi: EMULATED_RSSI,
      heapFree: EMULATED_HEAP_FREE,
      refreshCounts: state.refreshCounts,
      batteryMv: state.batteryMv,
      ...(error === null ? {} : { lastError: error }),
    });
  }

  /**
   * Posts a status report (protocol/SPEC.md → Status body). It never throws: a
   * report that cannot be sent must not break the poll loop.
   */
  async function reportStatus(error: string | null): Promise<void> {
    const token = storage.get(TOKEN_KEY);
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
      lastStatusMs = deviceMs;
    } catch (reportError) {
      publish({ lastError: describeError(reportError) });
    }
  }

  /** Reports the status when 15 of the device's minutes have passed. */
  async function reportStatusIfDue(): Promise<void> {
    if (deviceMs - lastStatusMs < STATUS_REPORT_INTERVAL_MS) {
      return;
    }
    await reportStatus(state.lastError);
  }

  /** Counts the refresh a decoded frame drew. */
  function countRefresh(kind: RefreshKind): RefreshCounts {
    return {
      ...state.refreshCounts,
      [kind]: state.refreshCounts[kind] + 1,
    };
  }

  /** Posts the pairing request and handles whichever answer comes back. */
  async function requestPairing(): Promise<void> {
    if (!running) {
      return;
    }
    if (state.offline) {
      await offlineAttempt('POST', PAIR_PATH, requestPairing);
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

  /** Handles a `200` frame: decodes it, keeps its ETag, schedules the next poll. */
  async function acceptFrame(
    response: Response,
    bytes: Uint8Array,
  ): Promise<void> {
    noteSuccess();
    const frame = decodeFrame(response, bytes, state.frame);
    const responseEtag = response.headers.get('etag');
    if (responseEtag === null) {
      storage.remove(ETAG_KEY);
    } else {
      storage.set(ETAG_KEY, responseEtag);
    }
    const next = nextPollSeconds(response);
    publish({
      phase: 'ready',
      frame,
      nextPollSeconds: next,
      lastError: null,
      refreshCounts: countRefresh(frame.refresh),
      // A full clears the streak; anything else extends it. Once it reaches
      // the limit the next poll forces a full (see {@link framePollPath}).
      nonFullRefreshes:
        frame.refresh === 'full' ? 0 : state.nonFullRefreshes + 1,
    });
    await reportStatusIfDue();
    schedule(next * 1000, pollFrame);
  }

  /** The `401` path: the token is dead, so wipe it and pair again. */
  async function returnToPairing(): Promise<void> {
    noteSuccess();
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

  /**
   * Polls `GET /frame` and handles the frame, `304` or `401` it answers with.
   * `full` asks for a full gray frame (`?full=1`) — Key3's short press, which
   * clears ghosting (protocol/SPEC.md → Buttons).
   */
  async function pollFrame(full = false): Promise<void> {
    if (!running) {
      return;
    }
    const token = storage.get(TOKEN_KEY);
    if (token === null) {
      await requestPairing();
      return;
    }

    // Key3's short press forces a full; otherwise panel health does once the
    // non-full streak reaches its limit (protocol/SPEC.md → Refresh policy).
    const path = full
      ? `${FRAME_PATH}?full=1`
      : framePollPath(state.nonFullRefreshes);

    // The toggle makes the network fail like it would when unreachable.
    if (state.offline) {
      await offlineAttempt('GET', path, pollFrame);
      return;
    }

    publish({ wakes: state.wakes + 1 });

    const etag = storage.get(ETAG_KEY);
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
      await pollFailed(describeError(error), pollFrame);
      return;
    }
    if (!running) {
      return;
    }

    if (response.status === 200) {
      await acceptFrame(response, bytes);
      return;
    }

    // Nothing changed: the panel keeps what it has, and the server still says
    // when to come back.
    if (response.status === 304) {
      noteSuccess();
      const next = nextPollSeconds(response);
      publish({ phase: 'ready', nextPollSeconds: next, lastError: null });
      await reportStatusIfDue();
      schedule(next * 1000, pollFrame);
      return;
    }

    // The device was removed in the dashboard: forget the token and pair again.
    if (response.status === 401) {
      await returnToPairing();
      return;
    }

    await pollFailed(`frame poll failed with ${response.status}`, pollFrame);
  }

  /**
   * Posts a `next` or `mode` press and draws the frame the server answers with
   * (protocol/SPEC.md → Buttons). The response is the same full frame as a
   * `200` poll, so it is handled the same way.
   */
  async function sendButton(key: 'next' | 'mode'): Promise<void> {
    const token = storage.get(TOKEN_KEY);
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
      await pollFailed(describeError(error), pollFrame);
      return;
    }
    if (!running) {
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

    await pollFailed(`button press failed with ${response.status}`, pollFrame);
  }

  /**
   * Presses a panel key (protocol/SPEC.md → Buttons). Key1/Key2 (`next`/`mode`)
   * post to the server, but do nothing while the network is down or after three
   * consecutive failures — the same refusal the firmware makes when offline.
   * Key3's short press (`full`) is local and always works.
   */
  async function pressKey(key: EmulatorKey): Promise<void> {
    if (!running) {
      return;
    }
    if (key === 'full') {
      // Nothing to refresh before the tab has a frame.
      if (storage.get(TOKEN_KEY) === null) {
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

  /**
   * Key3 held for {@link FACTORY_RESET_HOLD_MS}: factory-resets the tab. It
   * wipes its Wi-Fi, server and token and goes back to pairing, keeping its
   * hardware id (the physical unit is unchanged). Key3 works offline too.
   */
  async function factoryReset(): Promise<void> {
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
    if (!running) {
      return;
    }
    clearTimer();
    await run(() => requestPairing());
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
    // The tab touches its storage for the first time here, after mount: its
    // hardware id (found or minted) and its stored device id are published in
    // one update, so the first client render — which matched the server's —
    // gives way to the real values at once.
    publish({ hwId: readHwId(), deviceId: storage.get(DEVICE_ID_KEY) });
    await run(() =>
      storage.get(TOKEN_KEY) === null ? requestPairing() : pollFrame(),
    );
  }

  function stop(): void {
    running = false;
    clearTimer();
  }

  async function setOffline(offline: boolean): Promise<void> {
    if (state.offline === offline) {
      return;
    }
    publish({ offline });
    if (!running) {
      return;
    }
    // Fail (or retry) at once rather than waiting on the previous timer.
    clearTimer();
    await run(() =>
      storage.get(TOKEN_KEY) === null ? requestPairing() : pollFrame(),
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
