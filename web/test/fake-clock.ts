/**
 * A controllable clock for tests (web/SPEC.md, Testing Decisions).
 *
 * The server takes its `Clock` as a dependency, so tests never read the wall
 * clock: they set or advance this one and observe the behaviour the server
 * drives from it (dwell timing, quiet hours, expiry and so on).
 */

import type { Clock } from '../src/time/clock';

/** A `Clock` a test can set to an instant or advance by milliseconds. */
export interface FakeClock extends Clock {
  /** Jumps to an instant (a `Date`, an ISO string or epoch milliseconds). */
  set(when: Date | string | number): void;
  /** Moves time forward by `ms` milliseconds. */
  advance(ms: number): void;
}

/** Creates a clock starting at `start` (default: the epoch). */
export function createFakeClock(
  start: Date | string | number = 0,
): FakeClock {
  let current = toMillis(start);
  return {
    now: () => new Date(current),
    set: (when) => {
      current = toMillis(when);
    },
    advance: (ms) => {
      if (!Number.isFinite(ms)) {
        throw new RangeError(`advance() needs a finite number of ms, got ${ms}`);
      }
      current += ms;
    },
  };
}

function toMillis(value: Date | string | number): number {
  const date = value instanceof Date ? value : new Date(value);
  const millis = date.getTime();
  if (Number.isNaN(millis)) {
    throw new RangeError(`not a valid instant: ${String(value)}`);
  }
  return millis;
}
