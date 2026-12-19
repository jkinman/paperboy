/**
 * The shared browser-device core (ticket #96; web/SPEC.md → Device emulator
 * and Browser display).
 *
 * One browser Device's protocol behaviour behind a small interface, with
 * everything external — network, storage, timers and device configuration —
 * injected, so the Emulator and the Browser display share one protocol
 * implementation and it runs unchanged in a browser tab and in a test:
 *
 * - it pairs with the six-character code it shows on its fake panel, re-posting
 *   every 5 s until the owner claims it on the Devices page;
 * - it keeps its credential in the shell's storage through shell-owned keys;
 * - it polls `GET /frame`, decodes `gray2`/`bw1` with the shared `protocol`
 *   codec, follows `X-Paperboy-Next` and handles `304` and `401`;
 * - it reports its status like firmware, `POST /status` every 15 minutes and at
 *   the end of any wake that hit an error (protocol/SPEC.md → Status body),
 *   carrying `batteryMv` only when the shell's device configuration reports it;
 * - it has the panel's keys: Key1 (`next`) and Key2 (`mode`) post to the server
 *   and draw the frame it returns, Key3's short press asks for a full frame and
 *   Key3 held factory-resets it (#17). While offline, Key1 and Key2 do nothing
 *   but Key3 still works (protocol/SPEC.md → Offline behaviour);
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
 * the firmware uses. It carries no React and touches no browser globals: the
 * shell supplies storage, timers, the hardware id and the device identity.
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

/** The pairing call's path (protocol v1: every path is under `/api/v1`). */
export const PAIR_PATH = '/api/v1/devices/pair';
/** The frame poll's path. */
export const FRAME_PATH = '/api/v1/frame';
/**
 * The frame poll's path for a device: `?full=1` when a full refresh is forced
 * — either by Key3 or once {@link shouldForceFull} — so the server hands back a
 * full `gray2` frame (protocol/SPEC.md → Refresh policy). The request log then
 * shows the rule in action.
 */
function framePollPath(forceFull: boolean): string {
  return forceFull ? `${FRAME_PATH}?full=1` : FRAME_PATH;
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
/** The battery voltage the device reports until it is set, in millivolts. */
export const DEFAULT_BATTERY_MV = 4_000;
/** The most recent calls the request log keeps. */
const MAX_LOG_ENTRIES = 100;

/**
 * Consecutive non-full refreshes the device draws before it forces the next one
 * full (protocol/SPEC.md → Refresh policy: "after 5 non-full refreshes").
 */
export const NON_FULL_REFRESH_LIMIT = 5;

/**
 * Whether a device that has drawn `nonFullRefreshes` frames since its last full
 * must turn the next refresh into a full (`GET /frame?full=1`).
 */
export function shouldForceFull(nonFullRefreshes: number): boolean {
  return nonFullRefreshes >= NON_FULL_REFRESH_LIMIT;
}

/** The device's request, as the browser makes it (`fetch`'s first two arguments). */
export type BrowserDeviceFetch = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

/** The shell's key/value credential storage: `sessionStorage` or `localStorage` in a browser. */
export interface BrowserDeviceStorage {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/**
 * The shell's timers; the browser's `setTimeout` outside tests. The callback may
 * return its promise, which a browser ignores and a test can await.
 */
export interface BrowserDeviceTimers {
  setTimeout(callback: () => void | Promise<void>, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** The real timers, for the browser. */
export const realTimers: BrowserDeviceTimers = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => {
    globalThis.clearTimeout(handle as number);
  },
};

/** The transport and storage configuration shared by the browser Device shells. */
export interface BrowserDeviceConnectionOptions {
  /** The shell's `fetch`: the browser's, or the in-process routes in a test. */
  readonly fetch: BrowserDeviceFetch;
  /** The shell's credential storage. */
  readonly storage: BrowserDeviceStorage;
  /** The shell's timers. */
  readonly timers?: BrowserDeviceTimers;
}

/** The credential keys the shell owns, so its storage can scope them by profile or emulator id. */
export interface BrowserDeviceStorageKeys {
  readonly token: string;
  readonly deviceId: string;
  readonly etag: string;
}

/** One call the device made, as the request log shows it. */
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
export type BrowserDevicePhase = 'pairing' | 'ready';

/**
 * A panel key the device can press. `next` and `mode` are the server-side
 * buttons (Key1 and Key2); `full` is Key3's short press, which is local.
 */
export type BrowserDeviceKey = 'next' | 'mode' | 'full';

/** A decoded frame: the panel's pixels, however the server sent them. */
export interface BrowserDeviceFrame {
  readonly format: FrameFormat;
  readonly refresh: RefreshKind;
  /** Full-panel 4-gray levels, 0..3, row-major from the top-left. */
  readonly pixels: Uint8Array;
  /** The rectangle a partial frame covered, when there was one. */
  readonly window?: FrameWindow;
}

/** Everything a shell renders from the device. */
export interface BrowserDeviceState {
  readonly phase: BrowserDevicePhase;
  /** This device's hardware id, resolved from the shell when it starts. */
  readonly hwId: string;
  readonly deviceId: string | null;
  readonly pairingCode: string | null;
  readonly pairingExpiresS: number | null;
  readonly frame: BrowserDeviceFrame | null;
  /** Seconds until the next poll, from `X-Paperboy-Next`. */
  readonly nextPollSeconds: number | null;
  /** Every call, newest first. */
  readonly log: readonly RequestLogEntry[];
  readonly lastError: string | null;
  /** Whether the device is simulating a disconnected network. */
  readonly offline: boolean;
  /** Drawn over the retained frame after 3 consecutive failed attempts. */
  readonly offlineBadge: boolean;
  /** Consecutive failed attempts; zero once a call succeeds. */
  readonly failedAttempts: number;
  /** Poll wakes since the device started, reported as `wakes`. */
  readonly wakes: number;
  /** Refreshes drawn, by kind, reported as `refreshCounts`. */
  readonly refreshCounts: RefreshCounts;
  /**
   * Refreshes drawn since the last full. At {@link NON_FULL_REFRESH_LIMIT} the
   * next poll asks for a full (`GET /frame?full=1`).
   */
  readonly nonFullRefreshes: number;
  /** The battery voltage reported when battery reporting is enabled, in millivolts. */
  readonly batteryMv: number;
  /** How much faster than real time the device runs, for manual testing. */
  readonly speed: number;
}

export interface BrowserDeviceOptions
  extends Omit<BrowserDeviceConnectionOptions, 'timers'> {
  /** The shell's credential keys. */
  readonly storageKeys: BrowserDeviceStorageKeys;
  /** The shell's timers. */
  readonly timers: BrowserDeviceTimers;
  /** The firmware identity the device reports, e.g. `emulator/0.1.0`. */
  readonly fw: string;
  /** A fixed hardware id, for a test that wants a known unit. */
  readonly hwId?: string;
  /**
   * Resolves the hardware id when the device starts, from the shell (e.g. its
   * storage or a fresh id). Left out of the server snapshot; use {@link hwId}
   * for a fixed id.
   */
  readonly resolveHwId?: () => string;
  /** Whether status reports carry `batteryMv` (default true). */
  readonly reportBattery?: boolean;
  /** The initial battery voltage to report, in millivolts. */
  readonly batteryMv?: number;
  /** Starts with the network already simulated as down. */
  readonly offline?: boolean;
  /** Runs the device's clock this many times faster than real time (default 1). */
  readonly speed?: number;
}

/** The browser device the Emulator and Browser display shells drive. */
export interface BrowserDevice {
  /** Begins pairing, or polling when the shell's storage already has a token. */
  start(): Promise<void>;
  /** Stops the poll loop; `start` begins it again. */
  stop(): void;
  /**
   * Resumes at once: cancels the pending wait (for example a quiet-hours
   * sleep), then polls immediately with the stored ETag, or re-posts pairing
   * while pairing, and continues the schedule from the answer.
   */
  wake(): Promise<void>;
  /**
   * Turns the simulated network off or on. Going offline fails the next poll at
   * once and starts the backoff; coming back online polls again, which clears
   * the badge.
   */
  setOffline(offline: boolean): Promise<void>;
  /** Sets the battery voltage the status report carries. */
  setBatteryMv(millivolts: number): void;
  /** Runs the device's clock `speed` times faster than real time. */
  setSpeed(speed: number): void;
  /**
   * Presses a panel key (protocol/SPEC.md → Buttons). `next` and `mode` post to
   * the server and draw the frame it returns; while the network is down (or
   * after three consecutive failures) they do nothing. `full` is Key3's short
   * press: it always works and asks for a full gray frame.
   */
  pressKey(key: BrowserDeviceKey): Promise<void>;
  /**
   * Key3 held: factory-resets the device. It forgets its credential and returns
   * to pairing, keeping its hardware id. It works even while offline.
   */
  factoryReset(): Promise<void>;
  getState(): BrowserDeviceState;
  /**
   * The deterministic state before {@link start}: what a server render shows.
   * `useSyncExternalStore` takes it as its `getServerSnapshot`, so the server
   * render and the first client render agree; it reads no storage, resolves no
   * hardware id and carries no browser-only values.
   */
  getServerSnapshot(): BrowserDeviceState;
  /** Calls `listener` on every state change; returns an unsubscribe. */
  subscribe(listener: (state: BrowserDeviceState) => void): () => void;
}

export { memoryStorage } from '../lib/browser-storage';

/** The backoff before the attempt after `failures` consecutive failures. */
export function backoffSeconds(failures: number): number {
  const index = Math.min(
    Math.max(failures - 1, 0),
    OFFLINE_BACKOFF_SECONDS.length - 1,
  );
  return OFFLINE_BACKOFF_SECONDS[index];
}

/** A positive, finite speed, or the real-time default. */
export function normaliseSpeed(speed: number): number {
  return Number.isFinite(speed) && speed > 0 ? speed : 1;
}

/** Creates one browser device. */
export function createBrowserDevice(
  options: BrowserDeviceOptions,
): BrowserDevice {
  const { storage, storageKeys: keys, timers, fw } = options;
  const reportBattery = options.reportBattery ?? true;
  /**
   * The shell resolves this device's hardware id when it starts (see
   * {@link start}). It is left unset here — not read from storage, and not
   * generated — so the state a render builds, and the server snapshot that goes
   * with it, hold no browser-only value.
   */
  const initialHwId = options.hwId ?? '';

  /**
   * The state before the device starts: what a server render shows, and what
   * the first client render during hydration must match. It reads no storage and
   * generates no id — the hardware id and stored device id come from the shell,
   * which the server does not have, so they would disagree between the two
   * renders. {@link start} fills in the real values after mount, once the
   * effect runs.
   */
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
  /**
   * A Key3 full-frame request that has not yet been served. It survives offline
   * and error retries until a full frame is actually accepted, so a recovered
   * retry cannot fall back to a normal poll and take a `304`.
   */
  let pendingFull = false;

  function publish(patch: Partial<BrowserDeviceState>): void {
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
    // Run the device's clock fast for manual testing; it still thinks in its
    // own (unscaled) milliseconds.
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
      ...(reportBattery ? { batteryMv: state.batteryMv } : {}),
      ...(error === null ? {} : { lastError: error }),
    });
  }

  /**
   * Posts a status report (protocol/SPEC.md → Status body). It never throws: a
   * report that cannot be sent must not break the poll loop.
   */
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
      body: JSON.stringify({ hwId: state.hwId, fw, panel: PANEL_ID }),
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

  /**
   * Polls `GET /frame` and handles the frame, `304` or `401` it answers with.
   * `full` asks for a full gray frame (`?full=1`) — Key3's short press, which
   * clears ghosting (protocol/SPEC.md → Buttons).
   */
  async function pollFrame(full = false): Promise<void> {
    if (!running) {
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
    // Key3's short press forces a full; otherwise panel health does once the
    // non-full streak reaches its limit (protocol/SPEC.md → Refresh policy).
    const path = framePollPath(
      pendingFull || shouldForceFull(state.nonFullRefreshes),
    );

    // The toggle makes the network fail like it would when unreachable.
    if (state.offline) {
      await offlineAttempt('GET', path, pollFrame);
      return;
    }

    publish({ wakes: state.wakes + 1 });

    // Only offer the stored ETag once this tab has a Frame on the panel. A
    // reloaded page or a tab taking over from another has no pixels yet, so it
    // must fetch the current Frame rather than accept a blank `304`.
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
  async function pressKey(key: BrowserDeviceKey): Promise<void> {
    if (!running) {
      return;
    }
    if (key === 'full') {
      // Nothing to refresh before the device has a frame.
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

  /**
   * Key3 held for {@link FACTORY_RESET_HOLD_MS}: factory-resets the device. It
   * wipes its server credential and goes back to pairing, keeping its hardware
   * id (the physical unit is unchanged). Key3 works offline too.
   */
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
    if (!running) {
      return;
    }
    clearTimer();
    await run(() => requestPairing());
  }

  function wipeCredential(): void {
    storage.remove(keys.token);
    storage.remove(keys.deviceId);
    storage.remove(keys.etag);
  }

  async function start(): Promise<void> {
    if (running) {
      return;
    }
    running = true;
    // The shell touches its storage for the first time here, after mount: its
    // hardware id (found or minted) and its stored device id are published in
    // one update, so the first client render — which matched the server's —
    // gives way to the real values at once.
    const hwId = options.resolveHwId ? options.resolveHwId() : initialHwId;
    publish({ hwId, deviceId: storage.get(keys.deviceId) });
    await run(() =>
      storage.get(keys.token) === null ? requestPairing() : pollFrame(),
    );
  }

  function stop(): void {
    running = false;
    clearTimer();
  }

  /**
   * Resumes immediately rather than waiting for the pending timer: cancels the
   * wait, polls with the stored ETag (so an unchanged Frame is a cheap `304`),
   * or re-posts pairing while pairing, then follows the server's schedule.
   */
  async function wake(): Promise<void> {
    if (!running) {
      return;
    }
    clearTimer();
    await run(() =>
      storage.get(keys.token) === null ? requestPairing() : pollFrame(),
    );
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

/** Decodes a `200` frame body into full-panel pixels using the shared codec. */
export function decodeFrame(
  response: Response,
  bytes: Uint8Array,
  previous: BrowserDeviceFrame | null,
): BrowserDeviceFrame {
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
export function nextPollSeconds(response: Response): number {
  const value = Number(response.headers.get(HEADERS.next));
  return Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : DEFAULT_NEXT_POLL_SECONDS;
}

/** Parses a JSON response body. */
function parseJson(bytes: Uint8Array): unknown {
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** A one-line description of an unknown thrown value. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
