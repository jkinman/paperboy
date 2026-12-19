import { describe, expect, it } from 'vitest';

import {
  createPollLoop,
  ERROR_RETRY_MS,
  type PollLoopState,
} from '../src/browser-device/poll-loop';
import { createFakeTimers } from './fake-timers';

function loopWith() {
  const timers = createFakeTimers();
  const store = {
    state: { lastError: null } as PollLoopState,
    patch(next: Partial<PollLoopState>) {
      store.state = { ...store.state, ...next };
    },
  };
  const loop = createPollLoop({
    timers,
    publish: store.patch,
  });
  return { loop, timers, store };
}

describe('the poll loop timer', () => {
  it('runs the scheduled callback after its delay', async () => {
    const { loop, timers } = loopWith();
    let ran = 0;
    loop.start();

    loop.schedule(60_000, async () => {
      ran += 1;
    });
    expect(timers.pendingMs).toBe(60_000);

    await timers.fire();
    expect(ran).toBe(1);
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
  it('retries a thrown call with the error retry delay and records it', async () => {
    const { loop, timers, store } = loopWith();
    loop.start();

    await loop.run(async () => {
      throw new Error('boom');
    });

    expect(store.state.lastError).toBe('boom');
    expect(timers.pendingMs).toBe(ERROR_RETRY_MS);
  });

  it('retryWith publishes the message and schedules the next run', async () => {
    const { loop, timers, store } = loopWith();
    let ran = 0;
    loop.start();

    loop.retryWith('poll failed', ERROR_RETRY_MS, async () => {
      ran += 1;
    });

    expect(store.state.lastError).toBe('poll failed');
    expect(timers.pendingMs).toBe(ERROR_RETRY_MS);

    await timers.fire();
    expect(ran).toBe(1);
  });
});
