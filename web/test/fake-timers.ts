import type { BrowserDeviceTimers } from '../src/browser-device/poll-loop';

export interface FakeTimers extends BrowserDeviceTimers {
  readonly pendingMs: number | null;
  fire(): Promise<void>;
}

export function createFakeTimers(): FakeTimers {
  let pending: { callback: () => void | Promise<void>; ms: number } | null =
    null;

  return {
    get pendingMs() {
      return pending?.ms ?? null;
    },
    setTimeout(callback, ms) {
      const timer = { callback, ms };
      pending = timer;
      return timer;
    },
    clearTimeout(handle) {
      if (pending === handle) {
        pending = null;
      }
    },
    async fire() {
      const timer = pending;
      pending = null;
      if (timer === null) {
        throw new Error('no timer is pending; nothing to fire');
      }
      await timer.callback();
    },
  };
}
