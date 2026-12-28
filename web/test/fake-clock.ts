import type { Clock } from '../src/time/clock';

export interface FakeClock extends Clock {
  set(when: Date | string | number): void;
  advance(ms: number): void;
}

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
