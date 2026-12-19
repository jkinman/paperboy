/**
 * The shared browser-device core (ticket #96; web/SPEC.md → Device emulator
 * and Browser display).
 *
 * The seam is the public device protocol: the core is driven directly with
 * injected fetch, storage, timers and device configuration, against the real
 * route handlers in process. That proves pairing, polling, buttons, status,
 * offline behaviour, the force-full rule and factory reset all live in the
 * shared core without React or browser globals.
 */

import { readFile } from 'node:fs/promises';

import {
  HEADERS,
  PANEL_HEIGHT,
  PANEL_ID,
  PANEL_WIDTH,
  statusSchema,
  unpackGray2,
} from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createBrowserDevice,
  memoryStorage,
  NON_FULL_REFRESH_LIMIT,
  type BrowserDeviceOptions,
  type BrowserDeviceStorageKeys,
} from '../src/browser-device/core';
import { EVERY_DAY } from '../src/schedule';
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

/** The committed hello frame with the cycling badge: the frame after Key2. */
const CYCLING_FRAME_GOLDEN = new URL(
  './golden-frames/badge-cycling.gray2',
  import.meta.url,
);

async function cyclingFramePixels(): Promise<Uint8Array> {
  return unpackGray2(new Uint8Array(await readFile(CYCLING_FRAME_GOLDEN)));
}

/** A scripted server: answers each request with the next response in turn. */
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

/** A `200` frame response holding the hello golden bytes. */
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

/** A JSON response, as the pairing API sends its two answers. */
function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** Runs `count` scheduled wakes in turn, as the browser would over time. */
async function fireTimes(timers: FakeTimers, count: number): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await timers.fire();
  }
}

/** Core storage keys owned by the shell, not the core. */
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

/** Opens one core configured like a browser display, through the real routes. */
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
    reportBattery: false,
    ...overrides,
  });
  return { device, storage, timers, requests };
}

/** Opens a core, pairs it with the dashboard and lets it draw its first frame. */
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
    expect(pairing.log).toEqual([
      {
        method: 'POST',
        path: '/api/v1/devices/pair',
        status: 202,
        bytes: expect.any(Number),
      },
    ]);
    expect(tab.timers.pendingMs).toBe(5_000);

    // The configured identity is the shell's, sent in the protocol's pair body.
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
    expect(
      state.log.map((entry) => `${entry.method} ${entry.path} ${entry.status}`),
    ).toEqual([
      'GET /api/v1/frame 200',
      'POST /api/v1/devices/pair 200',
      'POST /api/v1/devices/pair 202',
    ]);

    // Credentials use the shell-supplied storage keys, not emulator keys.
    expect(tab.storage.get(STORAGE_KEYS.token)).toBeTruthy();
    expect(tab.storage.get(STORAGE_KEYS.deviceId)).toBe(state.deviceId);
    expect(tab.storage.get(STORAGE_KEYS.etag)).toBeTruthy();
    expect(tab.storage.get('paperboy.emulator.token')).toBeNull();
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
      reportBattery: false,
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
    expect(state.log[0]).toEqual({
      method: 'GET',
      path: '/api/v1/frame',
      status: 304,
      bytes: 0,
    });
    expect(server.requests.map((request) => request.url)).toEqual([
      '/api/v1/devices/pair',
      '/api/v1/frame',
      '/api/v1/frame',
    ]);
    // The poll offered the ETag it was given, with the stored device token.
    const secondPollHeaders = new Headers(server.requests[2].init?.headers);
    expect(secondPollHeaders.get('if-none-match')).toBe('"first"');
    expect(secondPollHeaders.get('authorization')).toBe('Bearer token_1');
  });

  it('wakes from a quiet-hours sleep at once, revalidating with its ETag and following the resumed schedule', async () => {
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
    await api.dashboard.schedules.createQuietHours({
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

    // Quiet hours are open: the server told it to sleep until 07:00.
    const sleeping = tab.device.getState();
    expect(sleeping.nextPollSeconds).toBe(8 * 60 * 60);
    expect(tab.timers.pendingMs).toBe(8 * 60 * 60 * 1000);
    const etag = tab.storage.get(STORAGE_KEYS.etag);
    expect(etag).toBeTruthy();
    const framePolls = () =>
      tab.requests.filter((request) => request.input.startsWith('/api/v1/frame'));
    const pollsBefore = framePolls().length;

    // Quiet hours end while the display sleeps. Waking it cancels the long
    // wait, polls now with the stored ETag (so an unchanged Frame is a cheap
    // 304), and schedules the next poll from that answer.
    api.clock.set('2026-01-06T07:00:30.000Z');
    await tab.device.wake();

    const awake = tab.device.getState();
    expect(framePolls()).toHaveLength(pollsBefore + 1);
    expect(
      awake.log.find(
        (entry) => entry.method === 'GET' && entry.path === '/api/v1/frame',
      ),
    ).toEqual({
      method: 'GET',
      path: '/api/v1/frame',
      status: 304,
      bytes: 0,
    });
    expect(awake.nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);
    const wakePoll = framePolls()[framePolls().length - 1]!;
    expect(new Headers(wakePoll.init?.headers).get('if-none-match')).toBe(
      etag,
    );
    const token = tab.storage.get(STORAGE_KEYS.token)!;
    expect((await api.deviceRecord(token))?.nextPollSeconds).toBe(60);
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

describe('browser-device core: buttons and status', () => {
  it('posts Key1 and Key2 through POST /button and draws the returned frames', async () => {
    const api = await harness();
    const tab = await pairedCore(api);
    const pinned = Uint8Array.from(tab.device.getState().frame!.pixels);

    // Key1 (`next`) is a server call whose answer is the same pinned frame.
    await tab.device.pressKey('next');
    expect(tab.device.getState().log[0]).toMatchObject({
      method: 'POST',
      path: '/api/v1/button',
      status: 200,
    });
    expect(tab.device.getState().frame!.pixels).toEqual(pinned);

    // Key2 (`mode`) flips to cycling, and the frame it draws carries the
    // cycling badge.
    await tab.device.pressKey('mode');
    const state = tab.device.getState();
    expect(state.log[0]).toMatchObject({
      method: 'POST',
      path: '/api/v1/button',
      status: 200,
    });
    expect(state.frame!.format).toBe('gray2');
    expect(state.frame!.refresh).toBe('full');
    expect(state.frame!.pixels).toEqual(await cyclingFramePixels());
    expect(state.refreshCounts.full).toBe(3);
    const cycling = Uint8Array.from(state.frame!.pixels);

    // Key3's short press is local: it asks the server for a full gray frame.
    await tab.device.pressKey('full');
    const fullState = tab.device.getState();
    expect(fullState.log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame?full=1',
      status: 200,
    });
    expect(fullState.frame!.format).toBe('gray2');
    expect(fullState.frame!.refresh).toBe('full');
    expect(fullState.frame!.pixels).toEqual(cycling);
  });

  it('reports its configured firmware and omits batteryMv when battery reporting is off', async () => {
    const api = await harness();
    const tab = await pairedCore(api, {
      fw: 'display/0.1.0',
      hwId: 'display-test-1',
      reportBattery: false,
    });
    const deviceId = tab.device.getState().deviceId!;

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
      tab.device
        .getState()
        .log.some(
          (entry) =>
            entry.method === 'POST' &&
            entry.path === '/api/v1/status' &&
            entry.status === 204,
        ),
    ).toBe(true);
  });

  it('reports the adjustable battery voltage when battery reporting is on', async () => {
    const api = await harness();
    const tab = await pairedCore(api, {
      fw: 'emulator/0.1.0',
      hwId: 'emu-test-1',
      reportBattery: true,
      batteryMv: 3_800,
    });
    const deviceId = tab.device.getState().deviceId!;

    tab.device.setBatteryMv(3_712);
    await fireTimes(tab.timers, 16);

    const device = (await api.dashboard.listDevices()).find(
      (candidate) => candidate.id === deviceId,
    );
    expect(device!.status!.batteryMv).toBe(3_712);
    expect(device!.status!.fw).toBe('emulator/0.1.0');
  });
});

describe('browser-device core: offline, refresh policy and factory reset', () => {
  it('backs off while offline, draws the badge after three failures, and clears it online', async () => {
    const api = await harness();
    const tab = await pairedCore(api);
    const pixels = Uint8Array.from(tab.device.getState().frame!.pixels);

    await tab.device.setOffline(true);
    expect(tab.device.getState().log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame',
      status: 0,
      retryInSeconds: 60,
    });
    expect(tab.timers.pendingMs).toBe(60_000);

    await tab.timers.fire();
    expect(tab.device.getState().log[0].retryInSeconds).toBe(120);
    expect(tab.timers.pendingMs).toBe(120_000);

    await tab.timers.fire();
    expect(tab.device.getState().offlineBadge).toBe(true);
    expect(tab.device.getState().log[0].retryInSeconds).toBe(300);
    expect(tab.timers.pendingMs).toBe(300_000);

    await tab.timers.fire();
    expect(tab.device.getState().log[0].retryInSeconds).toBe(300);
    expect(tab.device.getState().failedAttempts).toBe(4);
    expect(tab.device.getState().frame!.pixels).toEqual(pixels);

    // Key1 and Key2 do nothing offline; Key3 still asks for a full frame.
    const callsBefore = tab.device.getState().log.length;
    await tab.device.pressKey('next');
    await tab.device.pressKey('mode');
    expect(tab.device.getState().log.length).toBe(callsBefore);
    await tab.device.pressKey('full');
    expect(tab.device.getState().log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame?full=1',
      status: 0,
      note: 'offline',
    });

    await tab.device.setOffline(false);
    const state = tab.device.getState();
    expect(state.offlineBadge).toBe(false);
    expect(state.failedAttempts).toBe(0);
    // Back online it serves the pending full-frame request rather than a 304.
    expect(
      state.log.find((entry) => entry.path.startsWith('/api/v1/frame')),
    ).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame?full=1',
      status: 200,
    });
    expect(state.frame!.refresh).toBe('full');
  });

  it('forces a full ?full=1 poll after five non-full refreshes', async () => {
    const api = await harness({
      frameInputs: createFakeFrameInputs({
        layout: valueLayout,
        data: { value: '1' },
      }),
    });
    const tab = await pairedCore(api);
    expect(tab.device.getState().refreshCounts).toEqual({
      full: 1,
      fast: 0,
      partial: 0,
    });
    expect(tab.device.getState().nonFullRefreshes).toBe(0);

    // Five small changes in a row: five partials, no full among them.
    for (let value = 2; value <= NON_FULL_REFRESH_LIMIT + 1; value += 1) {
      api.frameInputs.set({ data: { value: String(value) } });
      api.clock.advance(60_000);
      await tab.timers.fire();
      expect(tab.device.getState().frame!.refresh).toBe('partial');
    }
    expect(tab.device.getState().nonFullRefreshes).toBe(
      NON_FULL_REFRESH_LIMIT,
    );

    api.frameInputs.set({ data: { value: 'full-now' } });
    api.clock.advance(60_000);
    await tab.timers.fire();

    const state = tab.device.getState();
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

  it('factory-resets to pairing, wiping credentials while keeping its hardware id', async () => {
    const api = await harness();
    const tab = await pairedCore(api);
    const deviceId = tab.device.getState().deviceId!;
    expect(tab.storage.get(STORAGE_KEYS.token)).toBeTruthy();
    expect(tab.storage.get(STORAGE_KEYS.deviceId)).toBe(deviceId);
    expect(tab.storage.get(STORAGE_KEYS.etag)).toBeTruthy();

    await tab.device.factoryReset();

    const state = tab.device.getState();
    expect(state.phase).toBe('pairing');
    expect(state.hwId).toBe('display-test-1');
    expect(state.deviceId).toBeNull();
    expect(state.frame).toBeNull();
    expect(state.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(state.log[0]).toMatchObject({
      method: 'POST',
      path: '/api/v1/devices/pair',
      status: 202,
    });
    expect(tab.storage.get(STORAGE_KEYS.token)).toBeNull();
    expect(tab.storage.get(STORAGE_KEYS.deviceId)).toBeNull();
    expect(tab.storage.get(STORAGE_KEYS.etag)).toBeNull();
    expect(tab.timers.pendingMs).toBe(5_000);

    // The fresh pairing request keeps the same shell-owned hardware id.
    const lastPair = [...tab.requests]
      .reverse()
      .find((request) => request.input === '/api/v1/devices/pair');
    expect(JSON.parse(String(lastPair!.init?.body))).toMatchObject({
      hwId: 'display-test-1',
      fw: 'display/0.1.0',
    });
  });
});
