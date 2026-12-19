/**
 * The browser view core (ticket #129, ADR 0013, web/SPEC.md → View links).
 *
 * A **view** is one existing Device shown full-screen in a browser, driven by a
 * view link rather than a Device token. It is a thin sibling of the
 * browser-device core ({@link ./core}): it shares the frame decoding,
 * `X-Paperboy-Next` handling, backoff, offline badge and injected timers, but it
 * has no pairing, no hardware id, no status reports and no factory reset.
 *
 * It polls `GET /api/v1/view/frame` with the link token and offers its stored
 * ETag so an unchanged frame is a cheap `304`; it presses Next and Mode through
 * `POST /api/v1/view/button`. `401` is terminal — the link was revoked or the
 * Device was removed — so it stops and asks the shell to clear the stored token
 * ({@link BrowserViewOptions.onRevoked}) instead of re-pairing. Full re-fetches
 * the current frame locally, ignoring the ETag so it always repaints.
 */

import {
  ERROR_RETRY_MS,
  OFFLINE_BADGE_AFTER_FAILURES,
  backoffSeconds,
  decodeFrame,
  describeError,
  nextPollSeconds,
  type BrowserDeviceFetch,
  type BrowserDeviceFrame,
  type BrowserDeviceKey,
  type BrowserDeviceTimers,
} from './core';

/** The view frame poll's path. */
export const VIEW_FRAME_PATH = '/api/v1/view/frame';
/** The view button press path (`next`/`mode`). */
export const VIEW_BUTTON_PATH = '/api/v1/view/button';

/** `loading` before the first frame, `ready` once it has one, `revoked` on `401`. */
export type BrowserViewStatus = 'loading' | 'ready' | 'revoked';

/** Everything a view shell renders. */
export interface BrowserViewState {
  readonly status: BrowserViewStatus;
  readonly frame: BrowserDeviceFrame | null;
  /** Seconds until the next poll, from `X-Paperboy-Next`. */
  readonly nextPollSeconds: number | null;
  readonly lastError: string | null;
  /** Consecutive failed attempts; zero once a call succeeds. */
  readonly failedAttempts: number;
  /** Drawn over the retained frame after three consecutive failed attempts. */
  readonly offlineBadge: boolean;
}

export interface BrowserViewOptions {
  /** The shell's `fetch`: the browser's, or the in-process routes in a test. */
  readonly fetch: BrowserDeviceFetch;
  /** The shell's timers. */
  readonly timers: BrowserDeviceTimers;
  /**
   * Resolves the view token when the view starts: the URL fragment first, then
   * the shell's storage. A null result is a missing link and revokes at once.
   */
  readonly resolveToken: () => string | null;
  /**
   * Called when the server rejects the token (`401`), so the shell can clear it
   * from storage and show the revoked screen.
   */
  readonly onRevoked?: () => void;
}

/** The browser view the `/display/<deviceId>` shell drives. */
export interface BrowserView {
  /** Starts polling; a missing token revokes at once. */
  start(): Promise<void>;
  /** Stops the poll loop; `start` begins it again. */
  stop(): void;
  /**
   * Resumes at once: cancels the pending wait (for example a quiet-hours sleep)
   * and polls immediately, following the server's schedule.
   */
  wake(): Promise<void>;
  /**
   * Presses a panel key. Next and Mode post to the server and draw the frame it
   * returns; while offline (three consecutive failures) they do nothing. Full
   * re-fetches and repaints the current frame locally.
   */
  pressKey(key: BrowserDeviceKey): Promise<void>;
  getState(): BrowserViewState;
  /** The deterministic, token-free state a server render shows. */
  getServerSnapshot(): BrowserViewState;
  /** Calls `listener` on every state change; returns an unsubscribe. */
  subscribe(listener: (state: BrowserViewState) => void): () => void;
}

/** Creates one browser view. */
export function createBrowserView(options: BrowserViewOptions): BrowserView {
  const { timers } = options;

  const serverState: BrowserViewState = {
    status: 'loading',
    frame: null,
    nextPollSeconds: null,
    lastError: null,
    failedAttempts: 0,
    offlineBadge: false,
  };
  let state: BrowserViewState = serverState;
  const listeners = new Set<(next: BrowserViewState) => void>();
  let running = false;
  let timer: unknown = null;
  /** The view link token, resolved by the shell at {@link start}. */
  let token: string | null = null;
  /** The ETag of the frame on the panel, offered on the next poll. */
  let etag: string | null = null;

  function publish(patch: Partial<BrowserViewState>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener(state);
    }
  }

  /** Runs `next` after `delayMs` of the view's time, unless stopped. */
  function schedule(delayMs: number, next: () => Promise<void>): void {
    if (!running) {
      return;
    }
    clearTimer();
    timer = timers.setTimeout(() => {
      timer = null;
      return run(next);
    }, Math.max(0, Math.round(delayMs)));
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

  /** Makes one call and returns the response with its bytes. */
  async function call(
    method: string,
    path: string,
    init: RequestInit,
  ): Promise<{ response: Response; bytes: Uint8Array }> {
    const response = await options.fetch(path, { ...init, method });
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { response, bytes };
  }

  /** Handles a real failed attempt: report it, then back off. */
  async function pollFailed(
    message: string,
    next: () => Promise<void>,
  ): Promise<void> {
    const retryInSeconds = backoffSeconds(noteFailure());
    publish({ lastError: message });
    schedule(retryInSeconds * 1000, next);
  }

  /** Handles a `200` frame: decodes it, keeps its ETag, schedules the next poll. */
  async function acceptFrame(
    response: Response,
    bytes: Uint8Array,
  ): Promise<void> {
    noteSuccess();
    const frame = decodeFrame(response, bytes, state.frame);
    etag = response.headers.get('etag');
    const next = nextPollSeconds(response);
    publish({
      status: 'ready',
      frame,
      nextPollSeconds: next,
      lastError: null,
    });
    schedule(next * 1000, pollFrame);
  }

  /**
   * The `401` path: the link was revoked or the Device removed. It keeps the
   * frame it has and stops, asking the shell to clear the stored token.
   */
  function revoke(): void {
    if (state.status === 'revoked') {
      return;
    }
    clearTimer();
    publish({ status: 'revoked', nextPollSeconds: null, lastError: null });
    options.onRevoked?.();
  }

  /**
   * Polls the view frame and handles the frame, `304` or `401` it answers with.
   * `fresh` asks without the ETag, so Full always gets a `200` and repaints.
   */
  async function pollFrame(fresh = false): Promise<void> {
    if (!running || state.status === 'revoked') {
      return;
    }
    if (token === null) {
      revoke();
      return;
    }

    // Only offer the ETag once this view has a frame on the panel: a reload or
    // takeover has no pixels yet, so it must fetch rather than accept a 304.
    const offeredEtag = !fresh && state.frame !== null ? etag : null;
    let response: Response;
    let bytes: Uint8Array;
    try {
      ({ response, bytes } = await call('GET', VIEW_FRAME_PATH, {
        headers: {
          authorization: `Bearer ${token}`,
          ...(offeredEtag === null ? {} : { 'if-none-match': offeredEtag }),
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
      publish({ status: 'ready', nextPollSeconds: next, lastError: null });
      schedule(next * 1000, pollFrame);
      return;
    }

    // The link was revoked or the Device removed: terminal, unlike a device.
    if (response.status === 401) {
      revoke();
      return;
    }

    await pollFailed(`frame poll failed with ${response.status}`, pollFrame);
  }

  /**
   * Posts a `next` or `mode` press through the view and draws the frame the
   * server answers with; the response is the same full frame as a `200` poll.
   */
  async function sendButton(key: 'next' | 'mode'): Promise<void> {
    if (token === null) {
      return;
    }

    let response: Response;
    let bytes: Uint8Array;
    try {
      ({ response, bytes } = await call('POST', VIEW_BUTTON_PATH, {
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
      revoke();
      return;
    }

    await pollFailed(`key press failed with ${response.status}`, pollFrame);
  }

  /**
   * Presses a panel key. Next and Mode change the Device but do nothing while
   * offline; Full re-fetches and repaints the current frame locally.
   */
  async function pressKey(key: BrowserDeviceKey): Promise<void> {
    if (!running || state.status === 'revoked') {
      return;
    }
    if (key === 'full') {
      if (token === null) {
        return;
      }
      await pollFrame(true);
      return;
    }
    if (state.failedAttempts >= OFFLINE_BADGE_AFTER_FAILURES) {
      return;
    }
    await sendButton(key);
  }

  async function start(): Promise<void> {
    if (running) {
      return;
    }
    running = true;
    token = options.resolveToken();
    if (token === null) {
      revoke();
      return;
    }
    await run(() => pollFrame());
  }

  function stop(): void {
    running = false;
    clearTimer();
  }

  /** Resumes immediately, cancelling a quiet-hours wait and polling now. */
  async function wake(): Promise<void> {
    if (!running || state.status === 'revoked') {
      return;
    }
    clearTimer();
    await run(() => pollFrame());
  }

  return {
    start,
    stop,
    wake,
    pressKey,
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
