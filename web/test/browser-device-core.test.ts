import { readFile } from 'node:fs/promises';

import {
  HEADERS,
  PANEL_HEIGHT,
  PANEL_ID,
  PANEL_WIDTH,
  unpackGray2,
  type FrameWindow,
} from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createBrowserDevice,
  memoryStorage,
  NON_FULL_REFRESH_LIMIT,
  type BrowserDeviceOptions,
  type BrowserDeviceStorageKeys,
} from '../src/browser-device/core';
import { EVERY_DAY } from '../src/quiet-hours';
import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeFrameInputs } from './fake-frame-inputs';
import { createFakeTimers } from './fake-timers';
import { valueLayout } from './fixtures';

const open: ApiHarness[] = [];

const PINNED_FRAME_GOLDEN = new URL(
  './golden-frames/badge-pinned.gray2',
  import.meta.url,
);

async function pinnedFramePixels(): Promise<Uint8Array> {
  return unpackGray2(new Uint8Array(await readFile(PINNED_FRAME_GOLDEN)));
}

const CYCLING_FRAME_GOLDEN = new URL(
  './golden-frames/badge-cycling.gray2',
  import.meta.url,
);

async function cyclingFramePixels(): Promise<Uint8Array> {
  return unpackGray2(new Uint8Array(await readFile(CYCLING_FRAME_GOLDEN)));
}

function scriptedServer(responses: Response[]) {
  const requests: { url: string; init: RequestInit | undefined }[] = [];
  let index = 0;
  return {
    requests,
    fetch: async (input: string, init?: RequestInit) => {
      requests.push({ url: input, init });
      const response = responses[Math.min(index, responses.length - 1)];
      index += 1;
      return response.clone();
    },
  };
}

async function frameResponse(next: number, etag = '"hello"'): Promise<Response> {
  return new Response(new Uint8Array(await readFile(PINNED_FRAME_GOLDEN)), {
    status: 200,
    headers: {
      [HEADERS.format]: 'gray2',
      [HEADERS.refresh]: 'full',
      [HEADERS.next]: String(next),
      etag,
    },
  });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function inside(window: FrameWindow, x: number, y: number): boolean {
  return (
    x >= window.x &&
    x < window.x + window.w &&
    y >= window.y &&
    y < window.y + window.h
  );
}

const STORAGE_KEYS: BrowserDeviceStorageKeys = {
  token: 'paperboy.test.token',
  deviceId: 'paperboy.test.deviceId',
  etag: 'paperboy.test.etag',
};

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

function openCore(
  api: ApiHarness,
  overrides: Partial<BrowserDeviceOptions> = {},
) {
  const storage = memoryStorage();
  const timers = createFakeTimers();
  const requests: { readonly input: string; readonly init?: RequestInit }[] =
    [];
  const device = createBrowserDevice({
    fetch: (input, init) => {
      requests.push({ input, init });
      return api.request(input, init);
    },
    storage,
    timers,
    storageKeys: STORAGE_KEYS,
    fw: 'display/0.1.0',
    hwId: 'display-test-1',
    ...overrides,
  });
  return { device, storage, timers, requests };
}

async function pairedCore(
  api: ApiHarness,
  overrides: Partial<BrowserDeviceOptions> = {},
) {
  const tab = openCore(api, overrides);
  await tab.device.start();
  await api.dashboard.pairByCode(tab.device.getState().pairingCode!);
  await tab.timers.fire();
  return tab;
}

describe('browser-device core: pairing and polling', () => {
  it('pairs with the configured firmware identity and hardware id, then decodes the frame', async () => {
    const api = await harness();
    const tab = openCore(api);

    await tab.device.start();

    const pairing = tab.device.getState();
    expect(pairing.phase).toBe('pairing');
    expect(pairing.hwId).toBe('display-test-1');
    expect(pairing.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(pairing.pairingExpiresS).toBeGreaterThan(0);
    expect(pairing.frame).toBeNull();
    expect(tab.timers.pendingMs).toBe(5_000);

    const pairRequest = tab.requests[0];
    expect(pairRequest.input).toBe('/api/v1/devices/pair');
    expect(JSON.parse(String(pairRequest.init?.body))).toEqual({
      hwId: 'display-test-1',
      fw: 'display/0.1.0',
      panel: PANEL_ID,
    });

    expect(
      await api.dashboard.pairByCode(pairing.pairingCode!),
    ).toMatchObject({ ok: true });
    await tab.timers.fire();

    const state = tab.device.getState();
    expect(state.phase).toBe('ready');
    expect(state.deviceId).toBeTruthy();
    expect(state.pairingCode).toBeNull();
    expect(state.frame?.format).toBe('gray2');
    expect(state.frame?.refresh).toBe('full');
    expect(state.frame?.pixels).toEqual(await pinnedFramePixels());
    expect(state.nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);

    expect(tab.storage.get(STORAGE_KEYS.token)).toBeTruthy();
    expect(tab.storage.get(STORAGE_KEYS.deviceId)).toBe(state.deviceId);
    expect(tab.storage.get(STORAGE_KEYS.etag)).toBeTruthy();
  });

  it('polls following X-Paperboy-Next and keeps its frame through a 304', async () => {
    const server = scriptedServer([
      jsonResponse(200, { deviceId: 'device_1', token: 'token_1' }),
      await frameResponse(30, '"first"'),
      new Response(null, { status: 304, headers: { [HEADERS.next]: '90' } }),
    ]);
    const timers = createFakeTimers();
    const device = createBrowserDevice({
      fetch: server.fetch,
      storage: memoryStorage(),
      storageKeys: STORAGE_KEYS,
      timers,
      fw: 'display/0.1.0',
      hwId: 'display-test-1',
    });

    await device.start();
    expect(device.getState().nextPollSeconds).toBe(30);
    expect(timers.pendingMs).toBe(30_000);
    const pixels = Uint8Array.from(device.getState().frame!.pixels);

    await timers.fire();

    const state = device.getState();
    expect(state.phase).toBe('ready');
    expect(state.frame!.pixels).toEqual(pixels);
    expect(state.nextPollSeconds).toBe(90);
    expect(timers.pendingMs).toBe(90_000);
    expect(server.requests.map((request) => request.url)).toEqual([
      '/api/v1/devices/pair',
      '/api/v1/frame',
      '/api/v1/frame',
    ]);
    const secondPollHeaders = new Headers(server.requests[2].init?.headers);
    expect(secondPollHeaders.get('if-none-match')).toBe('"first"');
    expect(secondPollHeaders.get('authorization')).toBe('Bearer token_1');
  });

  it('wakes from a quiet-hours sleep at once, revalidating with its ETag', async () => {
    const api = await harness({
      now: '2026-01-05T23:00:00.000Z',
      frameInputs: createFakeFrameInputs({}),
    });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night',
      widgets: [
        {
          id: 'hello',
          type: 'hello',
          box: { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT },
        },
      ],
    });
    await api.settings.createQuietHours({
      name: 'Night',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    const tab = openCore(api);
    await tab.device.start();
    await api.dashboard.pairByCode(tab.device.getState().pairingCode!);
    await tab.timers.fire();

    expect(tab.device.getState().nextPollSeconds).toBe(8 * 60 * 60);
    expect(tab.timers.pendingMs).toBe(8 * 60 * 60 * 1000);
    const etag = tab.storage.get(STORAGE_KEYS.etag);
    expect(etag).toBeTruthy();
    const framePolls = () =>
      tab.requests.filter((request) => request.input.startsWith('/api/v1/frame'));
    const pollsBefore = framePolls().length;

    api.clock.set('2026-01-06T07:00:30.000Z');
    await tab.device.wake();

    expect(framePolls()).toHaveLength(pollsBefore + 1);
    expect(tab.device.getState().nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);
    const wakePoll = framePolls()[framePolls().length - 1]!;
    expect(new Headers(wakePoll.init?.headers).get('if-none-match')).toBe(
      etag,
    );
  });

  it('keeps a deterministic, storage-free server snapshot before start', () => {
    const storage = memoryStorage();
    storage.set(STORAGE_KEYS.token, 'existing-token');
    storage.set(STORAGE_KEYS.deviceId, 'device_existing');
    let resolved = 0;
    const device = createBrowserDevice({
      fetch: async () => new Response(null),
      storage,
      storageKeys: STORAGE_KEYS,
      timers: createFakeTimers(),
      fw: 'display/0.1.0',
      resolveHwId: () => {
        resolved += 1;
        return 'display-generated';
      },
    });

    const snapshot = device.getServerSnapshot();
    expect(device.getServerSnapshot()).toBe(device.getState());
    expect(snapshot.phase).toBe('pairing');
    expect(snapshot.hwId).toBe('');
    expect(snapshot.deviceId).toBeNull();
    expect(snapshot.frame).toBeNull();
    expect(resolved).toBe(0);
    const serialised = JSON.stringify(snapshot);
    expect(serialised).not.toContain('display-');
    expect(serialised).not.toContain('device_existing');
  });
});

describe('browser-device core: frames and keys', () => {
  it('posts Key1 and Key2 through POST /button and draws the returned frames', async () => {
    const api = await harness();
    const tab = await pairedCore(api);
    const pinned = Uint8Array.from(tab.device.getState().frame!.pixels);

    await tab.device.pressKey('next');
    expect(tab.device.getState().frame!.pixels).toEqual(pinned);

    await tab.device.pressKey('mode');
    const state = tab.device.getState();
    expect(state.frame!.format).toBe('gray2');
    expect(state.frame!.refresh).toBe('full');
    expect(state.frame!.pixels).toEqual(await cyclingFramePixels());
    const cycling = Uint8Array.from(state.frame!.pixels);

    await tab.device.pressKey('full');
    const fullState = tab.device.getState();
    expect(fullState.frame!.format).toBe('gray2');
    expect(fullState.frame!.refresh).toBe('full');
    expect(fullState.frame!.pixels).toEqual(cycling);
    const lastRequest = [...tab.requests].reverse()[0]!;
    expect(lastRequest.input).toBe('/api/v1/frame?full=1');
  });

  it('changes only a partial frame window', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({
        layout: valueLayout,
        data: { value: '1' },
      }),
    });
    const tab = await pairedCore(api);
    const before = Uint8Array.from(tab.device.getState().frame!.pixels);

    api.frameInputs.set({ data: { value: '2' } });
    api.clock.advance(60_000);
    await tab.timers.fire();

    const frame = tab.device.getState().frame!;
    expect(frame.refresh).toBe('partial');
    expect(frame.format).toBe('bw1');
    const window = frame.window;
    expect(window).toBeDefined();

    let insideChanges = 0;
    let outsideChanges = 0;
    for (let y = 0; y < PANEL_HEIGHT; y += 1) {
      for (let x = 0; x < PANEL_WIDTH; x += 1) {
        const pixel = y * PANEL_WIDTH + x;
        if (before[pixel] === frame.pixels[pixel]) {
          continue;
        }
        if (inside(window as FrameWindow, x, y)) {
          insideChanges += 1;
        } else {
          outsideChanges += 1;
        }
      }
    }
    expect(outsideChanges).toBe(0);
    expect(insideChanges).toBeGreaterThan(0);
  });

  it('forces a full ?full=1 poll after five non-full refreshes', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({
        layout: valueLayout,
        data: { value: '1' },
      }),
    });
    const tab = await pairedCore(api);

    for (let value = 2; value <= NON_FULL_REFRESH_LIMIT + 1; value += 1) {
      api.frameInputs.set({ data: { value: String(value) } });
      api.clock.advance(60_000);
      await tab.timers.fire();
      expect(tab.device.getState().frame!.refresh).toBe('partial');
    }

    api.frameInputs.set({ data: { value: 'full-now' } });
    api.clock.advance(60_000);
    await tab.timers.fire();

    const state = tab.device.getState();
    expect(state.frame!.refresh).toBe('full');
    expect(state.frame!.format).toBe('gray2');
    const lastFramePoll = [...tab.requests]
      .reverse()
      .find((request) => request.input.startsWith('/api/v1/frame'));
    expect(lastFramePoll?.input).toBe('/api/v1/frame?full=1');
  });
});

describe('browser-device core: reset', () => {
  it('wipes credentials and pairs again, keeping its hardware id', async () => {
    const api = await harness();
    const tab = await pairedCore(api);
    const deviceId = tab.device.getState().deviceId!;
    expect(tab.storage.get(STORAGE_KEYS.token)).toBeTruthy();
    expect(tab.storage.get(STORAGE_KEYS.deviceId)).toBe(deviceId);
    expect(tab.storage.get(STORAGE_KEYS.etag)).toBeTruthy();

    await tab.device.reset();

    const state = tab.device.getState();
    expect(state.phase).toBe('pairing');
    expect(state.hwId).toBe('display-test-1');
    expect(state.deviceId).toBeNull();
    expect(state.frame).toBeNull();
    expect(state.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(tab.storage.get(STORAGE_KEYS.token)).toBeNull();
    expect(tab.storage.get(STORAGE_KEYS.deviceId)).toBeNull();
    expect(tab.storage.get(STORAGE_KEYS.etag)).toBeNull();
    expect(tab.timers.pendingMs).toBe(5_000);

    const lastPair = [...tab.requests]
      .reverse()
      .find((request) => request.input === '/api/v1/devices/pair');
    expect(JSON.parse(String(lastPair!.init?.body))).toMatchObject({
      hwId: 'display-test-1',
      fw: 'display/0.1.0',
    });
  });

  it('wipes its token and returns to pairing when it gets a 401', async () => {
    const api = await harness();
    const tab = await pairedCore(api);
    const deviceId = tab.device.getState().deviceId!;

    expect(await api.dashboard.remove(deviceId)).toBe(true);
    await tab.timers.fire();

    const state = tab.device.getState();
    expect(state.phase).toBe('pairing');
    expect(state.deviceId).toBeNull();
    expect(state.frame).toBeNull();
    expect(tab.storage.get(STORAGE_KEYS.token)).toBeNull();
    expect(tab.timers.pendingMs).toBe(5_000);
  });
});
