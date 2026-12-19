export interface BrowserDeviceTimers {
  setTimeout(callback: () => void | Promise<void>, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const ERROR_RETRY_MS = 60_000;
export const OFFLINE_BACKOFF_SECONDS = [60, 120, 300] as const;
export const OFFLINE_BADGE_AFTER_FAILURES = 3;

export function backoffSeconds(failures: number): number {
  const index = Math.min(
    Math.max(failures - 1, 0),
    OFFLINE_BACKOFF_SECONDS.length - 1,
  );
  return OFFLINE_BACKOFF_SECONDS[index];
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface PollLoopState {
  readonly failedAttempts: number;
  readonly offlineBadge: boolean;
  readonly lastError: string | null;
}

export interface PollLoopOptions {
  readonly timers: BrowserDeviceTimers;
  readonly getState: () => PollLoopState;
  readonly publish: (patch: Partial<PollLoopState>) => void;
  readonly speed?: () => number;
  readonly onRetry?: (retryInSeconds: number) => void;
  readonly onFailure?: (message: string) => void | Promise<void>;
}

export interface PollLoop {
  isRunning(): boolean;
  elapsedMs(): number;
  start(): void;
  stop(): void;
  schedule(delayMs: number, next: () => Promise<void>): void;
  clearTimer(): void;
  run(next: () => Promise<void>): Promise<void>;
  retryWith(message: string, delayMs: number, next: () => Promise<void>): void;
  noteFailure(): number;
  noteSuccess(): void;
  pollFailed(message: string, next: () => Promise<void>): Promise<void>;
}

export function createPollLoop(options: PollLoopOptions): PollLoop {
  const speed = options.speed ?? (() => 1);
  let running = false;
  let timer: unknown = null;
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
