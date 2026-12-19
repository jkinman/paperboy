/**
 * The shared browser-device poll loop (ticket #96; web/SPEC.md → Device
 * emulator).
 *
 * The Emulator's device core and a view both drive this loop, so its own
 * behaviour is checked directly: the scaled timer, the retry-on-throw wrapper,
 * the failure streak and offline badge, and the backoff a failed poll waits.
 * It is injected with fake timers and plain state, with no browser at all.
 */

import { describe, expect, it } from 'vitest';

import {
  backoffSeconds,
  createPollLoop,
  ERROR_RETRY_MS,
  OFFLINE_BADGE_AFTER_FAILURES,
  type PollLoopState,
} from '../src/browser-device/poll-loop';
import { createFakeTimers } from './fake-timers';

/** A tiny shell state with the fields the loop reads and writes. */
function shell(): {
  readonly state: PollLoopState;
  readonly patch: (next: Partial<PollLoopState>) => void;
} {
  let state: PollLoopState = {
    failedAttempts: 0,
    offlineBadge: false,
    lastError: null,
  };
  return {
    get state() {
      return state;
    },
    patch(next) {
      state = { ...state, ...next };
    },
  };
}

function loopWith(
  options: { readonly speed?: number; readonly onRetry?: () => void; readonly onFailure?: () => void } = {},
) {
  const timers = createFakeTimers();
  const store = shell();
  const loop = createPollLoop({
    timers,
    getState: () => store.state,
    publish: store.patch,
    ...(options.speed === undefined ? {} : { speed: () => options.speed! }),
    ...(options.onRetry === undefined ? {} : { onRetry: options.onRetry }),
    ...(options.onFailure === undefined ? {} : { onFailure: options.onFailure }),
  });
  return { loop, timers, store };
}

describe('the poll loop timer', () => {
  it('runs the scheduled callback after its delay, and advances its own clock', async () => {
    const { loop, timers } = loopWith();
    let ran = 0;
    loop.start();

    loop.schedule(60_000, async () => {
      ran += 1;
    });
    expect(loop.elapsedMs()).toBe(60_000);
    expect(timers.pendingMs).toBe(60_000);

    await timers.fire();
    expect(ran).toBe(1);
  });

  it('scales the real delay by the shell speed but keeps its own clock unscaled', async () => {
    const { loop, timers } = loopWith({ speed: 60 });
    loop.start();

    loop.schedule(60_000, async () => {});
    expect(timers.pendingMs).toBe(1_000);
    expect(loop.elapsedMs()).toBe(60_000);
  });

  it('does nothing after stop, and clearTimer cancels a pending wait', async () => {
    const { loop, timers } = loopWith();
    let ran = 0;
    loop.start();
    loop.schedule(60_000, async () => {
      ran += 1;
    });

    loop.clearTimer();
    expect(timers.pendingMs).toBeNull();

    loop.stop();
    loop.schedule(60_000, async () => {
      ran += 1;
    });
    expect(timers.pendingMs).toBeNull();
    expect(ran).toBe(0);
  });
});

describe('the poll loop failures', () => {
  it('backs off a thrown call with the error retry delay', async () => {
    const { loop, timers, store } = loopWith();
    loop.start();

    await loop.run(async () => {
      throw new Error('boom');
    });

    expect(store.state.lastError).toBe('boom');
    expect(timers.pendingMs).toBe(ERROR_RETRY_MS);
  });

  it('counts consecutive failures, showing the badge at three, and clears them on success', () => {
    const { loop, store } = loopWith();

    expect(loop.noteFailure()).toBe(1);
    expect(store.state.offlineBadge).toBe(false);
    expect(loop.noteFailure()).toBe(2);
    expect(loop.noteFailure()).toBe(3);
    expect(store.state.offlineBadge).toBe(true);

    loop.noteSuccess();
    expect(store.state.failedAttempts).toBe(0);
    expect(store.state.offlineBadge).toBe(false);
  });

  it('publishes the error, hooks the retry, and schedules the protocol backoff', async () => {
    const { timers, store } = loopWith();
    const retries: number[] = [];
    let reported: string | null = null;
    const hooked = createPollLoop({
      timers,
      getState: () => store.state,
      publish: store.patch,
      speed: () => 60,
      onRetry: (seconds) => retries.push(seconds),
      onFailure: (message) => {
        reported = message;
      },
    });
    hooked.start();

    await hooked.pollFailed('poll failed', async () => {});

    expect(store.state.failedAttempts).toBe(1);
    expect(store.state.lastError).toBe('poll failed');
    expect(retries).toEqual([backoffSeconds(1)]);
    expect(reported).toBe('poll failed');
    // The backoff is in the loop's time; the speed scales the real delay.
    expect(timers.pendingMs).toBe((backoffSeconds(1) * 1000) / 60);
  });

  it('caps the backoff at the last protocol delay', () => {
    expect(backoffSeconds(1)).toBe(60);
    expect(backoffSeconds(2)).toBe(120);
    expect(backoffSeconds(9)).toBe(300);
    expect(OFFLINE_BADGE_AFTER_FAILURES).toBe(3);
  });
});
