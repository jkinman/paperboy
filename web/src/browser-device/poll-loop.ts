export interface BrowserDeviceTimers {
  setTimeout(callback: () => void | Promise<void>, delayMs: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const ERROR_RETRY_MS = 60_000;

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface PollLoopState {
  readonly lastError: string | null;
}

export interface PollLoopOptions {
  readonly timers: BrowserDeviceTimers;
  readonly publish: (patch: Partial<PollLoopState>) => void;
}

export interface PollLoop {
  isRunning(): boolean;
  start(): void;
  stop(): void;
  schedule(delayMs: number, next: () => Promise<void>): void;
  clearTimer(): void;
  run(next: () => Promise<void>): Promise<void>;
  retryWith(message: string, delayMs: number, next: () => Promise<void>): void;
}

export function createPollLoop(options: PollLoopOptions): PollLoop {
  let running = false;
  let timer: unknown = null;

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
    timer = options.timers.setTimeout(() => {
      timer = null;
      return run(next);
    }, Math.max(0, Math.round(delayMs)));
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

  return {
    isRunning: () => running,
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
  };
}
