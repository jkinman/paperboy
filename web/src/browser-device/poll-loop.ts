/**
 * The browser client poll loop (ticket #96; web/SPEC.md → Device emulator).
 *
 * The scheduling and failure handling shared by every browser client of the
 * device protocol: the Emulator's device core ({@link ./core}) and a view
 * ({@link ./view}). It owns one scaled timer, the protocol's backoff schedule,
 * the consecutive-failure streak and offline badge, and the wrapper that turns
 * a thrown call into a retry. Each shell supplies its own timers, state,
 * publishing and — when it has one — a hook for a failed attempt.
 *
 * It carries no React and touches no browser globals: the shell supplies its
 * timers and state, so the same loop runs in a browser tab and in a test.
 */

/**
 * The shell's timers; the browser's `setTimeout` outside tests. The callback may
 * return its promise, which a browser ignores and a test can await.
 */
export interface BrowserDeviceTimers {
  setTimeout(callback: () => void | Promise<void>, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** How long to wait after a failed call before trying again, in ms. */
export const ERROR_RETRY_MS = 60_000;
/** The retry delays after failed attempts while unreachable, in seconds. */
export const OFFLINE_BACKOFF_SECONDS = [60, 120, 300] as const;
/** Consecutive failures before the client draws its offline badge. */
export const OFFLINE_BADGE_AFTER_FAILURES = 3;

/** The backoff before the attempt after `failures` consecutive failures. */
export function backoffSeconds(failures: number): number {
  const index = Math.min(
    Math.max(failures - 1, 0),
    OFFLINE_BACKOFF_SECONDS.length - 1,
  );
  return OFFLINE_BACKOFF_SECONDS[index];
}

/** A one-line description of an unknown thrown value. */
export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The slice of a shell's state the loop reads and writes. */
export interface PollLoopState {
  /** Consecutive failed attempts; zero once a call succeeds. */
  readonly failedAttempts: number;
  /** Drawn over the retained frame after {@link OFFLINE_BADGE_AFTER_FAILURES}. */
  readonly offlineBadge: boolean;
  readonly lastError: string | null;
}

export interface PollLoopOptions {
  /** The shell's timers. */
  readonly timers: BrowserDeviceTimers;
  /** Reads the shell's current state (the failure streak and last error). */
  readonly getState: () => PollLoopState;
  /** Publishes a patch of state to the shell's listeners. */
  readonly publish: (patch: Partial<PollLoopState>) => void;
  /** Runs the loop's clock this many times faster than real time (default 1). */
  readonly speed?: () => number;
  /**
   * Called with the backoff after a failed attempt, before the error is
   * published (e.g. annotate the request log entry it is retried after).
   */
  readonly onRetry?: (retryInSeconds: number) => void;
  /**
   * Called with the failure message after it is published and before the
   * backoff is scheduled (e.g. a device reports the error at the end of a wake).
   */
  readonly onFailure?: (message: string) => void | Promise<void>;
}

/** The shared poll loop one browser client drives. */
export interface PollLoop {
  /** Whether the loop is running (started and not stopped). */
  isRunning(): boolean;
  /** The loop's own clock, in ms; it advances by every scheduled delay. */
  elapsedMs(): number;
  /** Marks the loop running, so {@link schedule} takes effect. */
  start(): void;
  /** Marks it stopped and cancels the pending wait. */
  stop(): void;
  /** Runs `next` after `delayMs` of the loop's time, unless stopped. */
  schedule(delayMs: number, next: () => Promise<void>): void;
  /** Cancels the pending wait. */
  clearTimer(): void;
  /** Runs `next`, recording any failure and arranging another try. */
  run(next: () => Promise<void>): Promise<void>;
  /** Reports a failed call and tries again later. */
  retryWith(message: string, delayMs: number, next: () => Promise<void>): void;
  /** Counts a failed attempt and shows the badge once three have passed. */
  noteFailure(): number;
  /** A successful call clears the failure streak and the badge. */
  noteSuccess(): void;
  /** Handles a real failed attempt: report it, then back off. */
  pollFailed(message: string, next: () => Promise<void>): Promise<void>;
}

/** Creates one poll loop over a shell's timers, state and publishing. */
export function createPollLoop(options: PollLoopOptions): PollLoop {
  const speed = options.speed ?? (() => 1);
  let running = false;
  let timer: unknown = null;
  /** The loop's own clock, in ms; it advances as the client sleeps. */
  let clockMs = 0;

  function clearTimer(): void {
    if (timer !== null) {
      options.timers.clearTimeout(timer);
      timer = null;
    }
  }

  function schedule(delayMs: number, next: () => Promise<void>): void {
    if (!running) {
      return;
    }
    clearTimer();
    clockMs += delayMs;
    // Run the clock fast for manual testing; the client still thinks in its own
    // (unscaled) milliseconds.
    const realDelayMs = Math.max(0, Math.round(delayMs / speed()));
    timer = options.timers.setTimeout(() => {
      timer = null;
      return run(next);
    }, realDelayMs);
  }

  async function run(next: () => Promise<void>): Promise<void> {
    try {
      await next();
    } catch (error) {
      retryWith(describeError(error), ERROR_RETRY_MS, next);
    }
  }

  function retryWith(
    message: string,
    delayMs: number,
    next: () => Promise<void>,
  ): void {
    options.publish({ lastError: message });
    schedule(delayMs, next);
  }

  function noteFailure(): number {
    const failedAttempts = options.getState().failedAttempts + 1;
    options.publish({
      failedAttempts,
      offlineBadge: failedAttempts >= OFFLINE_BADGE_AFTER_FAILURES,
    });
    return failedAttempts;
  }

  function noteSuccess(): void {
    const state = options.getState();
    if (state.failedAttempts === 0 && !state.offlineBadge) {
      return;
    }
    options.publish({ failedAttempts: 0, offlineBadge: false });
  }

  async function pollFailed(
    message: string,
    next: () => Promise<void>,
  ): Promise<void> {
    const retryInSeconds = backoffSeconds(noteFailure());
    options.onRetry?.(retryInSeconds);
    options.publish({ lastError: message });
    await options.onFailure?.(message);
    schedule(retryInSeconds * 1000, next);
  }

  return {
    isRunning: () => running,
    elapsedMs: () => clockMs,
    start() {
      running = true;
    },
    stop() {
      running = false;
      clearTimer();
    },
    schedule,
    clearTimer,
    run,
    retryWith,
    noteFailure,
    noteSuccess,
    pollFailed,
  };
}
