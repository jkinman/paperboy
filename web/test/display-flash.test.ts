/**
 * The browser display's E-ink flash preference and animation policy (ticket
 * #102, web/SPEC.md → Browser display → Refresh look).
 *
 * Quiet redraw is the default: a new Frame paints immediately with no flash,
 * whole panel for full/fast and window-only for partial. When the owner turns
 * E-ink flash on, each new Refresh instead plays the emulator's existing
 * refresh animation at normal speed (1×): full flashes black then white before
 * the Frame, fast flashes once, and partial only draws its window. The
 * preference is remembered in the browser profile's localStorage, off by
 * default, and every animation timer is cancelled when the Frame changes or the
 * panel unmounts. The policy is pure and driven by injected storage and timers,
 * so no browser or wall clock is needed to pin it.
 */

import type { FrameWindow } from 'protocol';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_EINK_FLASH,
  EINK_FLASH_KEY,
  browserEinkFlashStorage,
  framePaintPlan,
  readEinkFlash,
  scheduleRefresh,
  writeEinkFlash,
  type EinkFlashStorage,
  type PaintTimers,
} from '../src/display/flash';
import { stepRegion } from '../src/display/paint';
import { refreshAnimation } from '../src/emulator/refresh';

/** An in-memory stand-in for `window.localStorage`. */
function memoryFlashStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    storage: {
      getItem(key: string) {
        return values.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        values.set(key, value);
      },
    } satisfies EinkFlashStorage,
  };
}

/** Fake timers that run animation step callbacks in time order. */
function fakePaintTimers() {
  let now = 0;
  let nextHandle = 1;
  const pending = new Map<number, { at: number; callback: () => void }>();

  const timers: PaintTimers = {
    setTimeout(callback, delayMs) {
      const handle = nextHandle;
      nextHandle += 1;
      pending.set(handle, { at: now + delayMs, callback });
      return handle;
    },
    clearTimeout(handle) {
      pending.delete(handle);
    },
  };

  return {
    timers,
    get pendingCount() {
      return pending.size;
    },
    advanceTo(time: number) {
      now = time;
      for (;;) {
        const due = [...pending.entries()]
          .filter(([, timer]) => timer.at <= now)
          .sort((a, b) => a[1].at - b[1].at);
        if (due.length === 0) {
          return;
        }
        for (const [handle, timer] of due) {
          if (pending.delete(handle)) {
            timer.callback();
          }
        }
      }
    },
  };
}

describe('the E-ink flash preference', () => {
  it('defaults off and remembers the choice across reloads in profile storage', () => {
    expect(DEFAULT_EINK_FLASH).toBe(false);
    expect(EINK_FLASH_KEY).toBe('paperboy.display.einkFlash');

    const { storage, values } = memoryFlashStorage();
    expect(readEinkFlash(storage)).toBe(false);

    writeEinkFlash(storage, true);
    expect(values.get(EINK_FLASH_KEY)).toBe('1');
    expect(readEinkFlash(storage)).toBe(true);

    // A reload uses the same profile storage: the choice is still on.
    const reloaded = memoryFlashStorage(Object.fromEntries(values));
    expect(readEinkFlash(reloaded.storage)).toBe(true);

    writeEinkFlash(reloaded.storage, false);
    expect(readEinkFlash(reloaded.storage)).toBe(false);
  });

  it('treats anything but an explicit on value as off', () => {
    for (const stored of ['', '0', 'true', 'yes', '{}', 'null', 'on']) {
      expect(
        readEinkFlash(memoryFlashStorage({ [EINK_FLASH_KEY]: stored }).storage),
      ).toBe(false);
    }
  });

  it('falls back to off and never throws when storage is unavailable', () => {
    const blocked: EinkFlashStorage = {
      getItem() {
        throw new Error('storage blocked');
      },
      setItem() {
        throw new Error('storage blocked');
      },
    };

    expect(readEinkFlash(null)).toBe(false);
    expect(readEinkFlash(blocked)).toBe(false);
    expect(() => writeEinkFlash(null, true)).not.toThrow();
    expect(() => writeEinkFlash(blocked, true)).not.toThrow();
  });

  it('has no browser storage during a server render', () => {
    expect(typeof window).toBe('undefined');
    expect(browserEinkFlashStorage()).toBeNull();
  });
});

describe('the refresh paint policy', () => {
  const partialWindow: FrameWindow = { x: 10, y: 20, w: 30, h: 40 };

  it('paints immediately with no flash when E-ink flash is off', () => {
    expect(framePaintPlan({ refresh: 'full' }, false)).toEqual({
      mode: 'immediate',
      region: { x: 0, y: 0, w: 800, h: 480 },
    });
    expect(framePaintPlan({ refresh: 'fast' }, false)).toEqual({
      mode: 'immediate',
      region: { x: 0, y: 0, w: 800, h: 480 },
    });
    expect(
      framePaintPlan({ refresh: 'partial', window: partialWindow }, false),
    ).toEqual({
      mode: 'immediate',
      region: partialWindow,
    });
  });

  it('plays full, fast and partial at 1× when E-ink flash is on', () => {
    const full = framePaintPlan({ refresh: 'full' }, true);
    expect(full).toEqual({
      mode: 'animated',
      animation: refreshAnimation('full', 1),
    });
    if (full.mode !== 'animated') {
      throw new Error('expected full to animate');
    }
    expect(full.animation.durationMs).toBe(3_000);
    expect(full.animation.steps).toEqual([
      { atMs: 0, look: 'flash-black', region: 'panel' },
      { atMs: 1_000, look: 'flash-white', region: 'panel' },
      { atMs: 2_000, look: 'frame', region: 'panel' },
    ]);

    const fast = framePaintPlan({ refresh: 'fast' }, true);
    expect(fast).toEqual({
      mode: 'animated',
      animation: refreshAnimation('fast', 1),
    });
    if (fast.mode !== 'animated') {
      throw new Error('expected fast to animate');
    }
    expect(fast.animation.durationMs).toBe(1_500);
    expect(fast.animation.steps).toEqual([
      { atMs: 0, look: 'flash-black', region: 'panel' },
      { atMs: 750, look: 'frame', region: 'panel' },
    ]);
  });

  it('animates a partial only on its window', () => {
    const partial = framePaintPlan(
      { refresh: 'partial', window: partialWindow },
      true,
    );
    expect(partial).toEqual({
      mode: 'animated',
      animation: refreshAnimation('partial', 1),
    });
    if (partial.mode !== 'animated') {
      throw new Error('expected partial to animate');
    }
    expect(partial.animation.durationMs).toBe(300);
    expect(partial.animation.steps).toEqual([
      { atMs: 0, look: 'frame', region: 'window' },
    ]);
    expect(stepRegion(partial.animation.steps[0]!, { window: partialWindow })).toEqual(
      partialWindow,
    );
    expect(stepRegion({ region: 'panel' }, { window: partialWindow })).toEqual({
      x: 0,
      y: 0,
      w: 800,
      h: 480,
    });
    expect(stepRegion({ region: 'window' }, {})).toEqual({
      x: 0,
      y: 0,
      w: 800,
      h: 480,
    });
  });
});

describe('refresh animation timers', () => {
  it('plays the steps on their timings and cancels every pending timer on request', () => {
    const clock = fakePaintTimers();
    const painted: string[] = [];
    const cancel = scheduleRefresh(
      refreshAnimation('full', 1),
      clock.timers,
      (step) => painted.push(`${step.look}@${step.atMs}`),
    );

    expect(clock.pendingCount).toBe(3);
    expect(painted).toEqual([]);

    clock.advanceTo(0);
    expect(painted).toEqual(['flash-black@0']);

    clock.advanceTo(1_000);
    expect(painted).toEqual(['flash-black@0', 'flash-white@1000']);

    // Frame replacement or unmount clears the timers that have not fired.
    cancel();
    expect(clock.pendingCount).toBe(0);
    clock.advanceTo(2_000);
    clock.advanceTo(10_000);
    expect(painted).toEqual(['flash-black@0', 'flash-white@1000']);
  });

  it('stops an old Frame animation before a new Frame starts its own', () => {
    const clock = fakePaintTimers();
    const painted: string[] = [];
    const cancelFull = scheduleRefresh(
      refreshAnimation('full', 1),
      clock.timers,
      (step) => painted.push(`old:${step.look}`),
    );
    clock.advanceTo(0);

    cancelFull();
    scheduleRefresh(
      refreshAnimation('fast', 1),
      clock.timers,
      (step) => painted.push(`new:${step.look}`),
    );

    clock.advanceTo(750);
    clock.advanceTo(2_000);
    expect(painted).toEqual(['old:flash-black', 'new:flash-black', 'new:frame']);
  });
});
