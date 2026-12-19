/**
 * The browser display's Screen Wake Lock policy (ticket #106, web/SPEC.md →
 * Browser display → Awake and asleep).
 *
 * The display holds the browser's Screen Wake Lock while it is on and in use:
 * the tab is active, visible, and pairing or polling at the normal cadence.
 * The lock is released when the tab is hidden or passive (another tab has the
 * lease), or during a quiet-hours sleep — the server's `X-Paperboy-Next` is
 * longer than the normal 60 s poll — so the tablet can auto-lock. The policy is
 * pure; the shell wires it to the browser's Wake Lock API and resumes polling
 * when the display returns to view.
 */

import { DEFAULT_NEXT_POLL_SECONDS } from '../browser-device/core';
import type { TabGuardStatus } from '../lib/tab-guard';

/** Whether the document is visible ('visible') or hidden ('hidden'). */
export type DisplayVisibility = 'visible' | 'hidden';

/** The facts the wake-lock decision depends on. */
export interface WakeLockPolicyInput {
  /** This tab's part in the single-active-tab guard. */
  readonly tabStatus: TabGuardStatus;
  /** Whether the display tab is visible. */
  readonly visibility: DisplayVisibility;
  /** Seconds until the next poll from `X-Paperboy-Next`, or null while pairing. */
  readonly nextPollSeconds: number | null;
}

/**
 * Whether the server's next poll interval is a quiet-hours sleep: longer than
 * the normal 60 s poll (web/SPEC.md → Quiet hours).
 */
export function isQuietHoursSleep(nextPollSeconds: number | null): boolean {
  return (
    nextPollSeconds !== null && nextPollSeconds > DEFAULT_NEXT_POLL_SECONDS
  );
}

/**
 * Whether the display should hold the Screen Wake Lock: only the active,
 * visible tab, and only while pairing or polling normally — never during a
 * quiet-hours sleep.
 */
export function shouldHoldWakeLock(input: WakeLockPolicyInput): boolean {
  return (
    input.tabStatus === 'active' &&
    input.visibility === 'visible' &&
    !isQuietHoursSleep(input.nextPollSeconds)
  );
}

/** The slice of a browser Screen Wake Lock sentinel the display uses. */
export interface ScreenWakeLockSentinel {
  readonly released?: boolean;
  release(): Promise<void>;
  addEventListener?(type: 'release', listener: () => void): void;
  removeEventListener?(type: 'release', listener: () => void): void;
}

/** The Screen Wake Lock API (`navigator.wakeLock`). */
export interface ScreenWakeLockApi {
  request(type: 'screen'): Promise<ScreenWakeLockSentinel>;
}

/**
 * The browser pieces the wake-lock shell reads, injectable for tests:
 * `navigator.wakeLock` (or null when unsupported), document visibility, and
 * listeners for visibility changes and pointer gestures.
 */
export interface WakeLockEnvironment {
  readonly wakeLock: ScreenWakeLockApi | null;
  visibilityState(): DisplayVisibility;
  /** Calls `listener` on `visibilitychange`; returns an unsubscribe. */
  addVisibilityChangeListener(listener: () => void): () => void;
  /** Calls `listener` on a pointer gesture; returns an unsubscribe. */
  addGestureListener(listener: () => void): () => void;
}

/** The running wake-lock wiring for one `/display` tab. */
export interface DisplayWakeLock {
  close(): void;
}

/**
 * The slice of a tab session the wake lock drives. Both the browser display's
 * session and a view's session satisfy it, so one policy serves both.
 */
export interface WakeLockSession {
  /** The tab's guard state and the next poll it is waiting for. */
  getState(): {
    readonly tabStatus: TabGuardStatus;
    readonly display: { readonly nextPollSeconds: number | null };
  };
  /** Calls `listener` on every state change; returns an unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** Wakes the session to poll at once (e.g. on return to view). */
  wake(): Promise<void>;
}

/** The browser's Screen Wake Lock environment, or null during server rendering. */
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

/**
 * Wires a `/display` tab's session to the browser's Screen Wake Lock and
 * visibility events. The lock follows {@link shouldHoldWakeLock}: released
 * when hidden, passive, or asleep through quiet hours. Returning to view
 * requests the lock again and tells the session to wake and poll at once.
 * Missing or rejected Wake Lock support is ignored; a pointer gesture retries
 * a rejected request. The returned `close` releases the lock and listeners.
 */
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
      // A broken release must not break the display.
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
        // Unsupported or refused (e.g. no user gesture yet): silent until the
        // next pointer gesture or return to view retries.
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
