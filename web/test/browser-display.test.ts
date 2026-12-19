/**
 * The browser display's device behaviour (ticket #98, web/SPEC.md → Browser
 * display).
 *
 * The seam is the public device protocol: the `/display` shell's device is
 * driven with injected storage, timers and a real `fetch` pointed at the
 * in-process route handlers, exactly as firmware would. The tests observe what
 * the owner and dashboard see — the pairing code, the first Frame, the Device
 * row and its status — and the profile storage that lets a reload resume the
 * same Device.
 */

import { readFile } from 'node:fs/promises';

import { PANEL_ID, statusSchema, unpackGray2 } from 'protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { memoryStorage } from '../src/browser-device/core';
import {
  DISPLAY_FW,
  createBrowserDisplay,
  displayStorage,
} from '../src/display/device';
import { refreshRegion } from '../src/display/paint';
import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeFrameInputs } from './fake-frame-inputs';
import { createFakeTimers, type FakeTimers } from './fake-timers';
import { valueLayout } from './fixtures';

const open: ApiHarness[] = [];

/** The committed hello frame with the default pinned badge: a new device's frame. */
const PINNED_FRAME_GOLDEN = new URL(
  './golden-frames/badge-pinned.gray2',
  import.meta.url,
);

async function pinnedFramePixels(): Promise<Uint8Array> {
  return unpackGray2(new Uint8Array(await readFile(PINNED_FRAME_GOLDEN)));
}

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

/** Opens a browser display on one browser profile's storage. */
function openDisplay(
  api: ApiHarness,
  options: {
    readonly storage?: ReturnType<typeof memoryStorage>;
    readonly timers?: FakeTimers;
    readonly fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  } = {},
) {
  const storage = options.storage ?? memoryStorage();
  const timers = options.timers ?? createFakeTimers();
  const requests: { readonly input: string; readonly init?: RequestInit }[] =
    [];
  const display = createBrowserDisplay({
    storage,
    timers,
    fetch: (input, init) => {
      requests.push({ input, init });
      return options.fetch ? options.fetch(input, init) : api.request(input, init);
    },
  });
  return { display, storage, timers, requests };
}

/** Pairs a display through the dashboard and lets it draw its first Frame. */
async function pairedDisplay(api: ApiHarness) {
  const tab = openDisplay(api);
  await tab.display.start();
  await api.dashboard.pairByCode(tab.display.getState().pairingCode!);
  await tab.timers.fire();
  return tab;
}

/** Runs `count` scheduled wakes in turn, as the browser would over time. */
async function fireTimes(timers: FakeTimers, count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await timers.fire();
  }
}

describe('browser display pairing', () => {
  it('shows a pairing code, pairs as Browser display, and draws its first Frame', async () => {
    const api = await harness();
    const tab = openDisplay(api);

    await tab.display.start();

    const pairing = tab.display.getState();
    expect(pairing.phase).toBe('pairing');
    expect(pairing.hwId).toMatch(/^display-/);
    expect(pairing.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(pairing.pairingExpiresS).toBeGreaterThan(0);
    expect(pairing.frame).toBeNull();
    expect(tab.timers.pendingMs).toBe(5_000);

    // It identifies itself with the display firmware and the protocol panel.
    const pairRequest = tab.requests[0];
    expect(pairRequest.input).toBe('/api/v1/devices/pair');
    expect(JSON.parse(String(pairRequest.init?.body))).toEqual({
      hwId: pairing.hwId,
      fw: DISPLAY_FW,
      panel: PANEL_ID,
    });
    expect(DISPLAY_FW).toBe('display/0.1.0');

    expect(
      await api.dashboard.pairByCode(pairing.pairingCode!),
    ).toMatchObject({ ok: true });
    await tab.timers.fire();

    const state = tab.display.getState();
    expect(state.phase).toBe('ready');
    expect(state.deviceId).toBeTruthy();
    expect(state.pairingCode).toBeNull();
    expect(state.frame?.format).toBe('gray2');
    expect(state.frame?.refresh).toBe('full');
    expect(state.frame?.pixels).toEqual(await pinnedFramePixels());
    expect(state.nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);

    const added = (await api.dashboard.listDevices()).find(
      (device) => device.id === state.deviceId,
    );
    expect(added).toBeDefined();
    expect(added!.name).toBe('Browser display');
    expect(added!.hwId).toBe(state.hwId);
  });

  it('keeps one Device per browser profile: reload resumes the same Device without creating another', async () => {
    const api = await harness();
    const first = await pairedDisplay(api);
    const deviceId = first.display.getState().deviceId!;
    const hwId = first.display.getState().hwId;
    first.display.stop();
    expect(
      (await api.dashboard.listDevices()).filter(
        (device) => device.hwId === hwId,
      ),
    ).toHaveLength(1);

    // A reload is the same profile: the same storage, a fresh page.
    const reloaded = openDisplay(api, {
      storage: first.storage,
      timers: createFakeTimers(),
    });
    await reloaded.display.start();

    const state = reloaded.display.getState();
    expect(state.phase).toBe('ready');
    expect(state.deviceId).toBe(deviceId);
    expect(state.hwId).toBe(hwId);
    // It went straight to polling; a paired profile never pairs again.
    expect(state.log.map((entry) => entry.path)).toEqual(['/api/v1/frame']);
    const devices = (await api.dashboard.listDevices()).filter(
      (device) => device.hwId === hwId,
    );
    expect(devices).toHaveLength(1);
    expect(devices[0]!.id).toBe(deviceId);
  });

  it('stores the profile identity in localStorage, falling back to memory when unavailable', () => {
    const backing = new Map<string, string>();
    const localStorage = {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem: (key: string, value: string) => {
        backing.set(key, value);
      },
      removeItem: (key: string) => {
        backing.delete(key);
      },
    };
    vi.stubGlobal('window', { localStorage });
    try {
      const storage = displayStorage();
      storage.set('paperboy.test', 'yes');
      expect(backing.get('paperboy.test')).toBe('yes');
      expect(storage.get('paperboy.test')).toBe('yes');
      storage.remove('paperboy.test');
      expect(backing.has('paperboy.test')).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }

    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('storage blocked');
      },
    });
    try {
      const storage = displayStorage();
      storage.set('paperboy.memory', 'fallback');
      expect(storage.get('paperboy.memory')).toBe('fallback');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('browser display status and lifecycle', () => {
  it('reports status with display firmware and without batteryMv', async () => {
    const api = await harness();
    const tab = await pairedDisplay(api);
    const deviceId = tab.display.getState().deviceId!;

    // Status goes out every 15 device-minutes; the server's poll is 60 s.
    await fireTimes(tab.timers, 16);

    const device = (await api.dashboard.listDevices()).find(
      (candidate) => candidate.id === deviceId,
    );
    const status = statusSchema.parse(device!.status);
    expect(status.fw).toBe('display/0.1.0');
    expect(status.batteryMv).toBeUndefined();
    expect(Object.hasOwn(status, 'batteryMv')).toBe(false);
    expect(status.refreshCounts.full).toBe(1);
    expect(device!.lastStatusAt).not.toBeNull();
    expect(
      tab.display
        .getState()
        .log.some(
          (entry) =>
            entry.method === 'POST' &&
            entry.path === '/api/v1/status' &&
            entry.status === 204,
        ),
    ).toBe(true);
  });

  it('returns to pairing when the Device is removed in the dashboard and its poll gets 401', async () => {
    const api = await harness();
    const tab = await pairedDisplay(api);
    const deviceId = tab.display.getState().deviceId!;
    const oldCode = tab.display.getState().pairingCode;

    expect(await api.dashboard.remove(deviceId)).toBe(true);
    await tab.timers.fire();

    const state = tab.display.getState();
    expect(state.phase).toBe('pairing');
    expect(state.deviceId).toBeNull();
    expect(state.frame).toBeNull();
    expect(state.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(state.pairingCode).not.toBe(oldCode);
    expect(state.log[0]).toMatchObject({
      method: 'POST',
      path: '/api/v1/devices/pair',
      status: 202,
    });
    expect(state.log[1]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame',
      status: 401,
    });
    expect(tab.timers.pendingMs).toBe(5_000);
  });

  it('keeps its last Frame and shows the offline badge after three failed attempts', async () => {
    const api = await harness();
    let failing = false;
    const tab = openDisplay(api, {
      fetch: (input, init) =>
        failing
          ? Promise.reject(new Error('network down'))
          : api.request(input, init),
    });
    await tab.display.start();
    await api.dashboard.pairByCode(tab.display.getState().pairingCode!);
    await tab.timers.fire();
    const pixels = Uint8Array.from(tab.display.getState().frame!.pixels);

    failing = true;
    await tab.timers.fire();
    expect(tab.display.getState().offlineBadge).toBe(false);
    await tab.timers.fire();
    expect(tab.display.getState().offlineBadge).toBe(false);
    await tab.timers.fire();

    const state = tab.display.getState();
    expect(state.failedAttempts).toBe(3);
    expect(state.offlineBadge).toBe(true);
    expect(state.frame!.pixels).toEqual(pixels);
    expect(state.lastError).toContain('network down');
  });

  it('ignores Next and Mode after three failures but accepts Full with ?full=1 and retries', async () => {
    const api = await harness();
    let failing = false;
    const tab = openDisplay(api, {
      fetch: (input, init) =>
        failing
          ? Promise.reject(new Error('network down'))
          : api.request(input, init),
    });
    await tab.display.start();
    await api.dashboard.pairByCode(tab.display.getState().pairingCode!);
    await tab.timers.fire();

    failing = true;
    await fireTimes(tab.timers, 3);
    expect(tab.display.getState().failedAttempts).toBe(3);

    // Key1 (`next`) and Key2 (`mode`) are ignored after three failures.
    const requestsBefore = tab.requests.length;
    await tab.display.pressKey('next');
    await tab.display.pressKey('mode');
    expect(tab.requests.length).toBe(requestsBefore);

    // Key3's short press (`full`) still asks for `?full=1` and schedules a retry.
    await tab.display.pressKey('full');
    expect(
      tab.requests.some((request) => request.input === '/api/v1/frame?full=1'),
    ).toBe(true);
    expect(tab.display.getState().failedAttempts).toBe(4);
    expect(tab.timers.pendingMs).toBe(300_000);

    // Recovering the network lets the retry serve the pending full frame,
    // clearing the badge and the forced-full request.
    failing = false;
    await tab.timers.fire();
    const state = tab.display.getState();
    expect(state.failedAttempts).toBe(0);
    expect(state.offlineBadge).toBe(false);
    expect(state.log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame?full=1',
      status: 200,
    });
    expect(state.frame!.refresh).toBe('full');
  });
});

describe('browser display refresh painting', () => {
  it('redraws the whole panel for full and fast, and only the window for partial', () => {
    const wholePanel = { x: 0, y: 0, w: 800, h: 480 };
    expect(refreshRegion({ refresh: 'full' })).toEqual(wholePanel);
    expect(refreshRegion({ refresh: 'fast' })).toEqual(wholePanel);
    expect(
      refreshRegion({
        refresh: 'partial',
        window: { x: 10, y: 20, w: 30, h: 40 },
      }),
    ).toEqual({ x: 10, y: 20, w: 30, h: 40 });
    expect(refreshRegion({ refresh: 'partial' })).toEqual(wholePanel);
  });

  it('applies a partial Refresh window over the retained Frame', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({
        layout: valueLayout,
        data: { value: '1' },
      }),
    });
    const tab = await pairedDisplay(api);
    const before = Uint8Array.from(tab.display.getState().frame!.pixels);
    expect(tab.display.getState().frame!.refresh).toBe('full');

    api.frameInputs.set({ data: { value: '2' } });
    api.clock.advance(60_000);
    await tab.timers.fire();

    const frame = tab.display.getState().frame!;
    expect(frame.refresh).toBe('partial');
    expect(frame.window).toBeDefined();
    const { x, y, w, h } = frame.window!;
    let changedInside = 0;
    for (let row = 0; row < 480; row += 1) {
      for (let column = 0; column < 800; column += 1) {
        const index = row * 800 + column;
        const inside =
          column >= x &&
          column < x + w &&
          row >= y &&
          row < y + h;
        if (inside) {
          if (frame.pixels[index] !== before[index]) {
            changedInside += 1;
          }
        } else {
          expect(frame.pixels[index]).toBe(before[index]);
        }
      }
    }
    expect(changedInside).toBeGreaterThan(0);
  });
});
