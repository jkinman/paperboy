import {
  PANEL_HEIGHT,
  PANEL_WIDTH,
  type FrameWindow,
} from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import {
  NON_FULL_REFRESH_LIMIT,
  shouldForceFull,
} from '../src/browser-device/core';
import {
  createEmulator,
  memoryStorage,
  type Emulator,
} from '../src/emulator/device';
import { refreshAnimation } from '../src/emulator/refresh';
import { newEmulatorHwId } from '../src/emulator/registry';
import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeFrameInputs } from './fake-frame-inputs';
import { createFakeTimers, type FakeTimers } from './fake-timers';
import { blockLayout, valueLayout } from './fixtures';

const open: ApiHarness[] = [];

async function harness(
  options?: Parameters<typeof createApiHarness>[0],
): Promise<ApiHarness> {
  const api = await createApiHarness(options);
  open.push(api);
  return api;
}

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

function openTab(api: ApiHarness): { emulator: Emulator; timers: FakeTimers } {
  const storage = memoryStorage();
  const timers = createFakeTimers();
  return {
    timers,
    emulator: createEmulator({
      storage,
      hwId: newEmulatorHwId(),
      timers,
      fetch: (input, init) => api.request(input, init),
    }),
  };
}

async function pair(
  api: ApiHarness,
  tab: { emulator: Emulator; timers: FakeTimers },
): Promise<void> {
  await tab.emulator.start();
  await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!);
  await tab.timers.fire();
}

function inside(window: FrameWindow, x: number, y: number): boolean {
  return (
    x >= window.x &&
    x < window.x + window.w &&
    y >= window.y &&
    y < window.y + window.h
  );
}

describe('refresh simulation: panel timing', () => {
  it('animates full, fast and partial distinctly, at roughly the panel timings', () => {
    const full = refreshAnimation('full');
    const fast = refreshAnimation('fast');
    const partial = refreshAnimation('partial');

    expect(full.durationMs).toBe(3_000);
    expect(fast.durationMs).toBe(1_500);
    expect(partial.durationMs).toBe(300);
    expect(full.durationMs).toBeGreaterThan(fast.durationMs);
    expect(fast.durationMs).toBeGreaterThan(partial.durationMs);

    expect(full.steps.map((step) => step.look)).toEqual([
      'flash-black',
      'flash-white',
      'frame',
    ]);
    expect(fast.steps.map((step) => step.look)).toEqual([
      'flash-black',
      'frame',
    ]);
    expect(full.steps.every((step) => step.region === 'panel')).toBe(true);
    expect(fast.steps.every((step) => step.region === 'panel')).toBe(true);

    expect(partial.steps.map((step) => step.look)).toEqual(['frame']);
    expect(partial.steps.every((step) => step.region === 'window')).toBe(true);
  });

  it('scales its timings, so a sped-up tab does not wait in real time', () => {
    const sped = refreshAnimation('full', 60);
    expect(sped.durationMs).toBe(50);
    expect(sped.steps.map((step) => step.atMs)).toEqual([0, 17, 33]);
  });

  it('forces a full only once the fifth non-full refresh has been drawn', () => {
    expect(shouldForceFull(0)).toBe(false);
    expect(shouldForceFull(NON_FULL_REFRESH_LIMIT - 1)).toBe(false);
    expect(shouldForceFull(NON_FULL_REFRESH_LIMIT)).toBe(true);
    expect(shouldForceFull(NON_FULL_REFRESH_LIMIT + 3)).toBe(true);
    expect(NON_FULL_REFRESH_LIMIT).toBe(5);
  });
});

describe('emulator refresh simulation: the device over the protocol', () => {
  it('changes only a partial frame window on the emulated panel', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({ layout: valueLayout, data: { value: '1' } }),
    });
    const tab = openTab(api);
    await pair(api, tab);
    const before = Uint8Array.from(tab.emulator.getState().frame!.pixels);

    api.frameInputs.set({ data: { value: '2' } });
    api.clock.advance(60_000);
    await tab.timers.fire();

    const state = tab.emulator.getState();
    expect(state.frame!.refresh).toBe('partial');
    expect(state.frame!.format).toBe('bw1');
    const window = state.frame!.window;
    expect(window).toBeDefined();

    let insideChanges = 0;
    let outsideChanges = 0;
    for (let y = 0; y < PANEL_HEIGHT; y += 1) {
      for (let x = 0; x < PANEL_WIDTH; x += 1) {
        const pixel = y * PANEL_WIDTH + x;
        if (before[pixel] === state.frame!.pixels[pixel]) {
          continue;
        }
        if (inside(window!, x, y)) {
          insideChanges += 1;
        } else {
          outsideChanges += 1;
        }
      }
    }
    expect(outsideChanges).toBe(0);
    expect(insideChanges).toBeGreaterThan(0);
  });

  it('replaces the 6th consecutive non-full refresh with ?full=1, and counts each kind', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({ layout: valueLayout, data: { value: '1' } }),
    });
    const tab = openTab(api);
    await pair(api, tab);

    expect(tab.emulator.getState().refreshCounts).toEqual({
      full: 1,
      fast: 0,
      partial: 0,
    });
    expect(tab.emulator.getState().nonFullRefreshes).toBe(0);

    for (let value = 2; value <= NON_FULL_REFRESH_LIMIT + 1; value += 1) {
      api.frameInputs.set({ data: { value: String(value) } });
      api.clock.advance(60_000);
      await tab.timers.fire();
      expect(tab.emulator.getState().frame!.refresh).toBe('partial');
    }
    expect(tab.emulator.getState().nonFullRefreshes).toBe(NON_FULL_REFRESH_LIMIT);

    api.frameInputs.set({ data: { value: 'full-now' } });
    api.clock.advance(60_000);
    await tab.timers.fire();

    const state = tab.emulator.getState();
    expect(state.frame!.refresh).toBe('full');
    expect(state.frame!.format).toBe('gray2');
    expect(state.log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame?full=1',
      status: 200,
    });
    expect(state.refreshCounts).toEqual({ full: 2, fast: 0, partial: 5 });
    expect(state.nonFullRefreshes).toBe(0);
  });

  it('counts a fast refresh too', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({
        layout: blockLayout('large', { x: 0, y: 0, w: PANEL_WIDTH, h: 240 }),
        data: { block: false },
      }),
    });
    const tab = openTab(api);
    await pair(api, tab);
    expect(tab.emulator.getState().refreshCounts.full).toBe(1);

    api.frameInputs.set({ data: { block: true } });
    api.clock.advance(60_000);
    await tab.timers.fire();

    const state = tab.emulator.getState();
    expect(state.frame!.refresh).toBe('fast');
    expect(state.frame!.window).toBeUndefined();
    expect(state.refreshCounts).toEqual({ full: 1, fast: 1, partial: 0 });
    expect(state.nonFullRefreshes).toBe(1);
  });
});
