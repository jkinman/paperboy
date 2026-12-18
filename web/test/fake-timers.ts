/**
 * A controllable timer for tests (web/SPEC.md, Testing Decisions).
 *
 * The emulator takes its timers as a dependency, so a test never waits on a
 * real clock: it reads the delay the emulator scheduled its next poll with, then
 * fires that timer and awaits the whole async chain, as the browser would.
 */

import type { EmulatorTimers } from '../src/emulator/device';

/** A `EmulatorTimers` a test can inspect and fire by hand. */
export interface FakeTimers extends EmulatorTimers {
  /** The delay of the one pending timer, or null when none is scheduled. */
  readonly pendingMs: number | null;
  /** Runs the pending timer's callback (and its whole chain), then clears it. */
  fire(): Promise<void>;
}

/** Creates fake timers that hold at most the one timer the emulator schedules. */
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
