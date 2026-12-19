import { DEFAULT_NEXT_POLL_SECONDS } from '../browser-device/core';
import type { TabGuardStatus } from '../lib/tab-guard';

export type DisplayVisibility = 'visible' | 'hidden';

export interface WakeLockPolicyInput {
  readonly tabStatus: TabGuardStatus;
  readonly visibility: DisplayVisibility;
  readonly nextPollSeconds: number | null;
}

export function isQuietHoursSleep(nextPollSeconds: number | null): boolean {
  return (
    nextPollSeconds !== null && nextPollSeconds > DEFAULT_NEXT_POLL_SECONDS
  );
}

export function shouldHoldWakeLock(input: WakeLockPolicyInput): boolean {
  return (
    input.tabStatus === 'active' &&
    input.visibility === 'visible' &&
    !isQuietHoursSleep(input.nextPollSeconds)
  );
}

export interface ScreenWakeLockSentinel {
  readonly released?: boolean;
  release(): Promise<void>;
  addEventListener?(type: 'release', listener: () => void): void;
  removeEventListener?(type: 'release', listener: () => void): void;
}

export interface ScreenWakeLockApi {
  request(type: 'screen'): Promise<ScreenWakeLockSentinel>;
}

export interface WakeLockEnvironment {
  readonly wakeLock: ScreenWakeLockApi | null;
  visibilityState(): DisplayVisibility;
  addVisibilityChangeListener(listener: () => void): () => void;
  addGestureListener(listener: () => void): () => void;
}

export interface DisplayWakeLock {
  close(): void;
}

export interface WakeLockSession {
  getState(): {
    readonly tabStatus: TabGuardStatus;
    readonly display: { readonly nextPollSeconds: number | null };
  };
  subscribe(listener: () => void): () => void;
  wake(): Promise<void>;
}

function browserWakeLockEnvironment(): WakeLockEnvironment | null {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  const wakeLock =
    typeof navigator === 'undefined'
      ? null
      : ((navigator as Navigator & { readonly wakeLock?: ScreenWakeLockApi })
          .wakeLock ?? null);
  return {
    wakeLock,
    visibilityState: () =>
      document.visibilityState === 'hidden' ? 'hidden' : 'visible',
    addVisibilityChangeListener(listener) {
      document.addEventListener('visibilitychange', listener);
      return () => document.removeEventListener('visibilitychange', listener);
    },
    addGestureListener(listener) {
      window.addEventListener('pointerdown', listener, { passive: true });
      return () => window.removeEventListener('pointerdown', listener);
    },
  };
}

export function createDisplayWakeLock(
  session: WakeLockSession,
  environment?: WakeLockEnvironment | null,
): DisplayWakeLock {
  if (environment === null) {
    return { close() {} };
  }
  const resolved = environment ?? browserWakeLockEnvironment();
  if (resolved === null) {
    return { close() {} };
  }
  const env: WakeLockEnvironment = resolved;

  let closed = false;
  let visibility = env.visibilityState();
  let sentinel: ScreenWakeLockSentinel | null = null;
  let requesting = false;
  let needsGesture = false;
  let releaseListener: (() => void) | null = null;

  function desired(): boolean {
    const state = session.getState();
    return shouldHoldWakeLock({
      tabStatus: state.tabStatus,
      visibility,
      nextPollSeconds: state.display.nextPollSeconds,
    });
  }

  function detachRelease(target: ScreenWakeLockSentinel): void {
    if (releaseListener !== null) {
      target.removeEventListener?.('release', releaseListener);
      releaseListener = null;
    }
  }

  function releaseSentinel(target: ScreenWakeLockSentinel): void {
    detachRelease(target);
    try {
      void Promise.resolve(target.release()).catch(() => {});
    } catch {
    }
  }

  function releaseHeld(): void {
    const held = sentinel;
    sentinel = null;
    if (held !== null) {
      releaseSentinel(held);
    }
  }

  function acquire(): void {
    const api = env.wakeLock;
    if (api === null || sentinel !== null || requesting || needsGesture) {
      return;
    }
    requesting = true;
    let pending: Promise<ScreenWakeLockSentinel>;
    try {
      pending = api.request('screen');
    } catch {
      requesting = false;
      needsGesture = true;
      return;
    }
    pending.then(
      (acquired) => {
        requesting = false;
        needsGesture = false;
        if (closed || !desired()) {
          releaseSentinel(acquired);
          return;
        }
        sentinel = acquired;
        const onRelease = () => {
          if (sentinel !== acquired) {
            return;
          }
          detachRelease(acquired);
          sentinel = null;
          sync();
        };
        releaseListener = onRelease;
        acquired.addEventListener?.('release', onRelease);
      },
      () => {
        requesting = false;
        needsGesture = true;
      },
    );
  }

  function sync(): void {
    if (closed) {
      return;
    }
    if (desired()) {
      acquire();
    } else {
      releaseHeld();
    }
  }

  function onVisibilityChange(): void {
    if (closed) {
      return;
    }
    const next = env.visibilityState();
    if (next === visibility) {
      return;
    }
    visibility = next;
    if (visibility === 'visible') {
      needsGesture = false;
      sync();
      void session.wake();
    } else {
      sync();
    }
  }

  function onGesture(): void {
    if (closed || visibility !== 'visible') {
      return;
    }
    needsGesture = false;
    sync();
  }

  const unsubscribe = session.subscribe(sync);
  const offVisibility = env.addVisibilityChangeListener(onVisibilityChange);
  const offGesture = env.addGestureListener(onGesture);
  sync();

  return {
    close() {
      if (closed) {
        return;
      }
      closed = true;
      unsubscribe();
      offVisibility();
      offGesture();
      releaseHeld();
    },
  };
}
