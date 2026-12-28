import {
  decodeFrame,
  nextPollSeconds,
  type BrowserDeviceFetch,
  type BrowserDeviceFrame,
  type BrowserDeviceKey,
  type BrowserDeviceTimers,
} from './core';
import {
  createPollLoop,
  describeError,
  type PollLoop,
} from './poll-loop';

export const VIEW_FRAME_PATH = '/api/v1/view/frame';
export const VIEW_BUTTON_PATH = '/api/v1/view/button';

export const OFFLINE_BACKOFF_SECONDS = [60, 120, 300] as const;
export const OFFLINE_BADGE_AFTER_FAILURES = 3;

export function backoffSeconds(failures: number): number {
  const index = Math.min(
    Math.max(failures - 1, 0),
    OFFLINE_BACKOFF_SECONDS.length - 1,
  );
  return OFFLINE_BACKOFF_SECONDS[index];
}

export type BrowserViewStatus = 'loading' | 'ready' | 'revoked' | 'missing';

export interface BrowserViewState {
  readonly status: BrowserViewStatus;
  readonly frame: BrowserDeviceFrame | null;
  readonly nextPollSeconds: number | null;
  readonly lastError: string | null;
  readonly failedAttempts: number;
  readonly offlineBadge: boolean;
}

export interface BrowserViewOptions {
  readonly fetch: BrowserDeviceFetch;
  readonly timers: BrowserDeviceTimers;
  readonly resolveToken: () => string | null;
  readonly onRevoked?: () => void;
}

export interface BrowserView {
  start(): Promise<void>;
  stop(): void;
  wake(): Promise<void>;
  pressKey(key: BrowserDeviceKey): Promise<void>;
  getState(): BrowserViewState;
  getServerSnapshot(): BrowserViewState;
  subscribe(listener: (state: BrowserViewState) => void): () => void;
}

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
  let token: string | null = null;
  let etag: string | null = null;

  function publish(patch: Partial<BrowserViewState>): void {
    state = { ...state, ...patch };
    for (const listener of listeners) {
      listener(state);
    }
  }

  const loop: PollLoop = createPollLoop({ timers, publish });

  function noteSuccess(): void {
    if (state.failedAttempts === 0 && !state.offlineBadge) {
      return;
    }
    publish({ failedAttempts: 0, offlineBadge: false });
  }

  async function pollFailed(
    message: string,
    next: () => Promise<void>,
  ): Promise<void> {
    const failedAttempts = state.failedAttempts + 1;
    publish({
      failedAttempts,
      offlineBadge: failedAttempts >= OFFLINE_BADGE_AFTER_FAILURES,
      lastError: message,
    });
    loop.schedule(backoffSeconds(failedAttempts) * 1000, next);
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
    loop.schedule(next * 1000, pollFrame);
  }

  function revoke(): void {
    if (state.status === 'revoked') {
      return;
    }
    loop.clearTimer();
    publish({ status: 'revoked', nextPollSeconds: null, lastError: null });
    options.onRevoked?.();
  }

  function missingLink(): void {
    if (state.status === 'missing') {
      return;
    }
    loop.clearTimer();
    publish({ status: 'missing', nextPollSeconds: null, lastError: null });
  }

  function isStopped(): boolean {
    return state.status === 'revoked' || state.status === 'missing';
  }

  async function pollFrame(fresh = false): Promise<void> {
    if (!loop.isRunning() || isStopped()) {
      return;
    }
    if (token === null) {
      missingLink();
      return;
    }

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
    if (!loop.isRunning()) {
      return;
    }

    if (response.status === 200) {
      await acceptFrame(response, bytes);
      return;
    }

    if (response.status === 304) {
      noteSuccess();
      const next = nextPollSeconds(response);
      publish({ status: 'ready', nextPollSeconds: next, lastError: null });
      loop.schedule(next * 1000, pollFrame);
      return;
    }

    if (response.status === 401) {
      revoke();
      return;
    }

    await pollFailed(`frame poll failed with ${response.status}`, pollFrame);
  }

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
    if (!loop.isRunning()) {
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

  async function pressKey(key: BrowserDeviceKey): Promise<void> {
    if (!loop.isRunning() || isStopped()) {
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
    if (loop.isRunning()) {
      return;
    }
    loop.start();
    token = options.resolveToken();
    if (token === null) {
      missingLink();
      return;
    }
    await loop.run(() => pollFrame());
  }

  function stop(): void {
    loop.stop();
  }

  async function wake(): Promise<void> {
    if (!loop.isRunning() || isStopped()) {
      return;
    }
    loop.clearTimer();
    await loop.run(() => pollFrame());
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
