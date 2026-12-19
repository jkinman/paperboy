/**
 * The emulator's device behaviour (ticket #7, web/SPEC.md → Device emulator).
 *
 * The seam is the public device protocol: a tab is an emulator driven by a real
 * `fetch` pointed at the in-process route handlers, so pairing, polling and the
 * token are exercised exactly as the firmware would, and the test observes what
 * the owner sees — the pairing code, the decoded frame, the request log.
 */

import { readFile } from 'node:fs/promises';

import { HEADERS, statusSchema, unpackGray2 } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { EMULATOR_OPEN_TTL_MS } from '../src/device/pairing';
import {
  EMULATOR_FW,
  BUTTON_PATH,
  PAIR_PATH,
  browserStorage,
  createEmulator,
  emulatorTabScope,
  memoryStorage,
  type EmulatorStorage,
} from '../src/emulator/device';
import {
  createEmulatorRegistry,
  emulatorEntryState,
  newEmulatorHwId,
} from '../src/emulator/registry';
import {
  createMemoryTabTransports,
  type MemoryTabTransports,
} from '../src/lib/tab-guard';
import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeTimers } from './fake-timers';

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

/** Each simulated browser profile has its own tab-guard hub (localStorage). */
const browserTabHubs = new WeakMap<EmulatorStorage, MemoryTabTransports>();

function tabHubFor(storage: EmulatorStorage): MemoryTabTransports {
  let hub = browserTabHubs.get(storage);
  if (hub === undefined) {
    hub = createMemoryTabTransports();
    browserTabHubs.set(storage, hub);
  }
  return hub;
}

/**
 * Opens an emulator tab: one addressable emulator (`emu-…`) reading and writing
 * its own record in the browser-profile storage, with its own timers, fetching
 * through the real route handlers in process. Tabs of one browser share the
 * storage (as they share localStorage), so passing the same storage to two tabs
 * with different ids models two emulators side by side.
 */
function openTab(
  api: ApiHarness,
  options: {
    readonly storage?: EmulatorStorage;
    readonly hwId?: string;
    readonly speed?: number;
  } = {},
) {
  const storage = options.storage ?? memoryStorage();
  const hwId = options.hwId ?? newEmulatorHwId();
  const timers = createFakeTimers();
  const requests: {
    readonly url: string;
    readonly init: RequestInit | undefined;
  }[] = [];
  return {
    storage,
    hwId,
    timers,
    requests,
    emulator: createEmulator({
      storage,
      hwId,
      timers,
      fetch: (input, init) => {
        requests.push({ url: input, init });
        return api.request(input, init);
      },
      tabTransport: tabHubFor(storage).connect(emulatorTabScope(hwId)),
      ...(options.speed === undefined ? {} : { speed: options.speed }),
    }),
  };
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

describe('emulator tab', () => {
  it('shows a pairing code when the tab opens', async () => {
    const api = await harness();

    const tab = openTab(api);
    await tab.emulator.start();

    const state = tab.emulator.getState();
    expect(state.phase).toBe('pairing');
    expect(state.hwId).toBe(tab.hwId);
    expect(state.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(state.pairingExpiresS).toBeGreaterThan(0);
    expect(state.frame).toBeNull();
    expect(state.log).toEqual([
      {
        method: 'POST',
        path: '/api/v1/devices/pair',
        status: 202,
        bytes: expect.any(Number),
      },
    ]);
    // The device re-posts every 5 s while it waits, as the firmware does.
    expect(tab.timers.pendingMs).toBe(5_000);
    // Opening the emulator id saves its record in this browser's registry.
    expect(createEmulatorRegistry(tab.storage).get(tab.hwId)).toMatchObject({
      hwId: tab.hwId,
      token: null,
      deviceId: null,
      etag: null,
    });
  });

  it('shows the default device frame once the owner claims the code on the Devices page', async () => {
    const api = await harness();
    const tab = openTab(api);
    await tab.emulator.start();
    const code = tab.emulator.getState().pairingCode!;

    expect(await api.dashboard.pairByCode(code)).toMatchObject({ ok: true });

    // The 5 s re-post is the post that collects the token, and it then polls.
    await tab.timers.fire();

    const state = tab.emulator.getState();
    expect(state.phase).toBe('ready');
    expect(state.deviceId).toBeTruthy();
    expect(state.pairingCode).toBeNull();
    expect(state.frame?.format).toBe('gray2');
    expect(state.frame?.refresh).toBe('full');
    // The decoded pixels are the committed default device frame, 800x480 levels.
    expect(state.frame?.pixels).toHaveLength(800 * 480);
    expect(state.frame?.pixels).toEqual(await pinnedFramePixels());

    // Polling follows X-Paperboy-Next: 60 s from the frame, then again.
    expect(state.nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);

    // The request log: every call, newest first, with method, path, status, size.
    expect(
      state.log.map((entry) => `${entry.method} ${entry.path} ${entry.status}`),
    ).toEqual([
      'GET /api/v1/frame 200',
      'POST /api/v1/devices/pair 200',
      'POST /api/v1/devices/pair 202',
    ]);
    expect(state.log[0].bytes).toBe(96_000);
    expect(state.log.every((entry) => entry.path.startsWith('/api/v1/'))).toBe(
      true,
    );
  });

  it('pairs two emulator ids in one browser as two separate devices', async () => {
    const api = await harness();
    // One localStorage shared by both tabs, keyed by each emulator's hwId.
    const storage = memoryStorage();
    const alpha = openTab(api, { storage, hwId: 'emu-alpha' });
    const beta = openTab(api, { storage, hwId: 'emu-beta' });
    await alpha.emulator.start();
    await beta.emulator.start();

    // Two ids are two units with two codes and their own credentials.
    expect(alpha.emulator.getState().hwId).toBe('emu-alpha');
    expect(beta.emulator.getState().hwId).toBe('emu-beta');
    const codeAlpha = alpha.emulator.getState().pairingCode!;
    const codeBeta = beta.emulator.getState().pairingCode!;
    expect(codeBeta).not.toBe(codeAlpha);

    expect(await api.dashboard.pairByCode(codeAlpha)).toMatchObject({ ok: true });
    expect(await api.dashboard.pairByCode(codeBeta)).toMatchObject({ ok: true });
    await alpha.timers.fire();
    await beta.timers.fire();

    const idAlpha = alpha.emulator.getState().deviceId!;
    const idBeta = beta.emulator.getState().deviceId!;
    expect(idBeta).not.toBe(idAlpha);
    expect(alpha.emulator.getState().frame?.pixels).toEqual(await pinnedFramePixels());
    expect(beta.emulator.getState().frame?.pixels).toEqual(await pinnedFramePixels());

    const records = createEmulatorRegistry(storage);
    expect(records.list().map((record) => record.hwId)).toEqual([
      'emu-alpha',
      'emu-beta',
    ]);
    expect(records.get('emu-alpha')?.token).toBeTruthy();
    expect(records.get('emu-beta')?.token).toBeTruthy();
    expect(records.get('emu-alpha')?.token).not.toBe(
      records.get('emu-beta')?.token,
    );
    expect(records.get('emu-alpha')?.deviceId).toBe(idAlpha);
    expect(records.get('emu-beta')?.deviceId).toBe(idBeta);

    const listed = (await api.dashboard.listDevices()).map((device) => device.id);
    expect(listed).toEqual(expect.arrayContaining([idAlpha, idBeta]));
  });

  it('resumes the same device when the emulator URL is reloaded or reopened', async () => {
    const api = await harness();
    const storage = memoryStorage();
    const hwId = 'emu-reload';
    const first = openTab(api, { storage, hwId });
    await first.emulator.start();
    await api.dashboard.pairByCode(first.emulator.getState().pairingCode!);
    await first.timers.fire();
    const deviceId = first.emulator.getState().deviceId!;
    first.emulator.stop();

    // Reopening the same URL is a fresh page over the same browser storage and
    // the same hwId: it resumes this record instead of pairing a new Device.
    const reloaded = openTab(api, { storage, hwId });
    await reloaded.emulator.start();

    const state = reloaded.emulator.getState();
    expect(state.phase).toBe('ready');
    expect(state.hwId).toBe(hwId);
    expect(state.deviceId).toBe(deviceId);
    // It went straight to polling; a paired emulator never pairs again.
    expect(state.log.map((entry) => entry.path)).toEqual(['/api/v1/frame']);
    expect(createEmulatorRegistry(storage).list()).toHaveLength(1);
  });

  it('falls back to memory storage when localStorage is unavailable', async () => {
    const api = await harness();
    const storage = browserStorage(() => {
      throw new Error('blocked');
    });
    const hwId = 'emu-memory';
    const first = openTab(api, { storage, hwId });
    await first.emulator.start();
    await api.dashboard.pairByCode(first.emulator.getState().pairingCode!);
    await first.timers.fire();
    const deviceId = first.emulator.getState().deviceId!;
    first.emulator.stop();

    const reopened = openTab(api, { storage, hwId });
    await reopened.emulator.start();

    const state = reopened.emulator.getState();
    expect(state.phase).toBe('ready');
    expect(state.deviceId).toBe(deviceId);
    expect(state.log.map((entry) => entry.path)).toEqual(['/api/v1/frame']);
  });

  it('polls again after the X-Paperboy-Next the server sends', async () => {
    const server = scriptedServer([
      jsonResponse(200, { deviceId: 'device_1', token: 'token_1' }),
      await frameResponse(120),
      await frameResponse(120),
    ]);
    const timers = createFakeTimers();
    const emulator = createEmulator({
      storage: memoryStorage(),
      hwId: 'emu-next',
      timers,
      fetch: server.fetch,
    });

    await emulator.start();

    expect(emulator.getState().nextPollSeconds).toBe(120);
    expect(timers.pendingMs).toBe(120_000);

    await timers.fire();

    expect(server.requests.map((request) => request.url)).toEqual([
      '/api/v1/devices/pair',
      '/api/v1/frame',
      '/api/v1/frame',
    ]);
    expect(timers.pendingMs).toBe(120_000);
  });

  it('keeps its frame and follows Next when the server answers 304', async () => {
    const server = scriptedServer([
      jsonResponse(200, { deviceId: 'device_1', token: 'token_1' }),
      await frameResponse(30, '"first"'),
      new Response(null, { status: 304, headers: { [HEADERS.next]: '90' } }),
    ]);
    const timers = createFakeTimers();
    const emulator = createEmulator({
      storage: memoryStorage(),
      hwId: 'emu-304',
      timers,
      fetch: server.fetch,
    });
    await emulator.start();
    const pixels = Uint8Array.from(emulator.getState().frame!.pixels);

    await timers.fire();

    const state = emulator.getState();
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
    // The poll offered the ETag it was given, so the server could say 304.
    const secondPoll = server.requests[2];
    expect(new Headers(secondPoll.init?.headers).get('if-none-match')).toBe(
      '"first"',
    );
  });

  it('gets a 304 from the real server when nothing changed', async () => {
    const api = await harness();
    const tab = openTab(api);
    await tab.emulator.start();
    await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!);
    await tab.timers.fire();
    const pixels = Uint8Array.from(tab.emulator.getState().frame!.pixels);

    // The next poll offers the ETag of the frame it holds, so the server can
    // answer 304 with no body at all.
    await tab.timers.fire();

    const state = tab.emulator.getState();
    expect(state.log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame',
      status: 304,
      bytes: 0,
    });
    expect(state.frame!.pixels).toEqual(pixels);
    expect(state.nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);
  });

  it('wipes its token and returns to pairing when it gets a 401', async () => {
    const api = await harness();
    const tab = openTab(api);
    await tab.emulator.start();
    const code = tab.emulator.getState().pairingCode!;
    await api.dashboard.pairByCode(code);
    await tab.timers.fire();
    const deviceId = tab.emulator.getState().deviceId!;

    // The owner removes the device in the dashboard; its next poll is a 401.
    expect(await api.dashboard.remove(deviceId)).toBe(true);
    await tab.timers.fire();

    const state = tab.emulator.getState();
    expect(state.phase).toBe('pairing');
    expect(state.deviceId).toBeNull();
    expect(state.frame).toBeNull();
    expect(state.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(state.pairingCode).not.toBe(code);
    // Newest first: the re-pair the 401 triggered, then the 401 itself.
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

  it('stops polling when the tab stops', async () => {
    const api = await harness();
    const tab = openTab(api);
    await tab.emulator.start();

    tab.emulator.stop();

    expect(tab.timers.pendingMs).toBeNull();
  });
});

/** Runs `count` scheduled wakes in turn, as the browser would over time. */
async function fireTimes(
  timers: ReturnType<typeof createFakeTimers>,
  count: number,
): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await timers.fire();
  }
}

describe('emulator status and offline behaviour', () => {
  it('reports its status like firmware, so the Devices page shows it', async () => {
    const api = await harness();
    const tab = openTab(api);
    await tab.emulator.start();
    await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!);
    await tab.timers.fire();

    // Status goes out every 15 device-minutes; the server's poll is 60 s.
    await fireTimes(tab.timers, 16);

    const device = (await api.dashboard.listDevices()).find(
      (candidate) => candidate.id === tab.emulator.getState().deviceId,
    );
    // It validates against the shared protocol schema, so the row is well-formed.
    const status = statusSchema.parse(device!.status);
    expect(status.fw).toBe(EMULATOR_FW);
    expect(status.awakeMs).toBeGreaterThan(0);
    expect(status.wakes).toBeGreaterThan(0);
    expect(status.resetReason).toBeTruthy();
    expect(status.refreshCounts.full).toBe(1); // the one device frame it drew
    expect(status.batteryMv).toBeGreaterThan(0);
    expect(device!.lastStatusAt).not.toBeNull();

    // The report is a real protocol call, in the log.
    expect(
      tab.emulator
        .getState()
        .log.some(
          (entry) =>
            entry.method === 'POST' &&
            entry.path === '/api/v1/status' &&
            entry.status === 204,
        ),
    ).toBe(true);
  });

  it('reports the error at the end of a wake that hit one', async () => {
    const server = scriptedServer([
      jsonResponse(200, { deviceId: 'device_1', token: 'token_1' }),
      new Response('boom', { status: 500 }),
      new Response(null, { status: 204 }),
    ]);
    const timers = createFakeTimers();
    const emulator = createEmulator({
      storage: memoryStorage(),
      hwId: 'emu-status-error',
      timers,
      fetch: server.fetch,
    });

    await emulator.start();

    const report = server.requests.find(
      (request) => request.url === '/api/v1/status',
    );
    expect(report).toBeDefined();
    const body = statusSchema.parse(JSON.parse(String(report!.init?.body)));
    expect(body.lastError).toContain('500');
    expect(emulator.getState().lastError).toContain('500');
  });

  it('sends an adjustable battery voltage', async () => {
    const api = await harness();
    const tab = openTab(api);
    await tab.emulator.start();
    await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!);
    await tab.timers.fire();

    tab.emulator.setBatteryMv(3_712);
    await fireTimes(tab.timers, 16);

    const device = (await api.dashboard.listDevices()).find(
      (candidate) => candidate.id === tab.emulator.getState().deviceId,
    );
    expect(device!.status!.batteryMv).toBe(3_712);
  });

  it('speeds its intervals up for manual testing', async () => {
    const server = scriptedServer([
      jsonResponse(200, { deviceId: 'device_1', token: 'token_1' }),
      await frameResponse(60),
      await frameResponse(60),
    ]);
    const timers = createFakeTimers();
    const emulator = createEmulator({
      storage: memoryStorage(),
      hwId: 'emu-speed',
      timers,
      fetch: server.fetch,
      speed: 60,
    });

    await emulator.start();

    expect(emulator.getState().speed).toBe(60);
    // 60 s of the device's time, at 60×: a real second before the next poll.
    expect(timers.pendingMs).toBe(1_000);
  });

  it('keeps its frame and backs off 60 s, 2 m then 5 m while offline', async () => {
    const api = await harness();
    const tab = openTab(api);
    await tab.emulator.start();
    await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!);
    await tab.timers.fire();
    const pixels = Uint8Array.from(tab.emulator.getState().frame!.pixels);

    await tab.emulator.setOffline(true);

    // The first attempt fails at once and schedules a retry 60 s out.
    expect(tab.emulator.getState().log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame',
      status: 0,
      retryInSeconds: 60,
    });
    expect(tab.timers.pendingMs).toBe(60_000);

    await tab.timers.fire();
    expect(tab.emulator.getState().log[0].retryInSeconds).toBe(120);
    expect(tab.timers.pendingMs).toBe(120_000);

    // Then 5 m, and 5 m again: the backoff never exceeds five minutes.
    await tab.timers.fire();
    expect(tab.emulator.getState().log[0].retryInSeconds).toBe(300);
    expect(tab.timers.pendingMs).toBe(300_000);

    await tab.timers.fire();
    expect(tab.emulator.getState().log[0].retryInSeconds).toBe(300);
    expect(tab.timers.pendingMs).toBe(300_000);

    // It never drew anything new: the last frame is still on the panel.
    expect(tab.emulator.getState().frame!.pixels).toEqual(pixels);
    expect(tab.emulator.getState().failedAttempts).toBe(4);
  });

  it('draws the offline badge after the third failure and clears it back online', async () => {
    const api = await harness();
    const tab = openTab(api);
    await tab.emulator.start();
    await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!);
    await tab.timers.fire();

    await tab.emulator.setOffline(true);
    expect(tab.emulator.getState().offlineBadge).toBe(false);
    await tab.timers.fire();
    expect(tab.emulator.getState().offlineBadge).toBe(false);
    await tab.timers.fire();
    expect(tab.emulator.getState().offlineBadge).toBe(true);

    await tab.emulator.setOffline(false);

    const state = tab.emulator.getState();
    expect(state.offlineBadge).toBe(false);
    expect(state.failedAttempts).toBe(0);
    // Back online it polls again: the newest call is a real frame poll.
    expect(state.log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame',
      status: 304,
    });
  });
});

describe('recovering an emulator URL not stored in this browser', () => {
  it('explains an unstored id and makes no pairing request until Pair again is clicked', async () => {
    const api = await harness();
    const storage = memoryStorage();
    const hwId = 'emu-elsewhere';

    // No saved record for this id in this browser: the page offers Pair again
    // instead of starting a device on its own.
    expect(emulatorEntryState(storage, hwId)).toBe('unstored');
    const tab = openTab(api, { storage, hwId });
    expect(tab.requests).toEqual([]);
    expect(tab.emulator.getState().log).toEqual([]);
    expect(createEmulatorRegistry(storage).list()).toEqual([]);

    // Clicking Pair again starts pairing with that same hwId and saves its record.
    await tab.emulator.start();
    const state = tab.emulator.getState();
    expect(state.phase).toBe('pairing');
    expect(state.hwId).toBe(hwId);
    expect(state.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(tab.requests).toHaveLength(1);
    expect(tab.requests[0]?.url).toBe(PAIR_PATH);
    expect(JSON.parse(String(tab.requests[0]?.init?.body))).toMatchObject({
      hwId,
    });
    expect(createEmulatorRegistry(storage).get(hwId)).not.toBeNull();
  });

  it('re-pairs the same hwId, preserving its Device row, name, layouts and state while invalidating the old token', async () => {
    const api = await harness();
    const originalStorage = memoryStorage();
    const hwId = 'emu-recover';
    const original = openTab(api, { storage: originalStorage, hwId });
    await original.emulator.start();
    await api.dashboard.pairByCode(original.emulator.getState().pairingCode!);
    await original.timers.fire();
    const deviceId = original.emulator.getState().deviceId!;
    const oldToken = createEmulatorRegistry(originalStorage).get(hwId)!.token!;

    // The owner customises the Device in the dashboard before recovery.
    const layout = await api.seedLayout({ name: 'Health', widgets: [] });
    expect(await api.dashboard.rename(deviceId, 'Kitchen')).toBe(true);
    await api.dashboard.addLayout(deviceId, layout.id);
    await api.dashboard.setMode(deviceId, 'cycling');
    await api.dashboard.setBadge(deviceId, false);
    const before = (await api.deviceRecord(oldToken))!;
    expect(await api.dashboard.deviceLayouts(deviceId)).toMatchObject([
      { layoutId: layout.id },
    ]);

    // Another browser opens the same URL: no stored record and no request yet.
    const newStorage = memoryStorage();
    expect(emulatorEntryState(newStorage, hwId)).toBe('unstored');
    const recovered = openTab(api, { storage: newStorage, hwId });
    expect(recovered.requests).toEqual([]);

    // Pair again uses the same hwId; claiming it collects a fresh token.
    await recovered.emulator.start();
    const pairAgainRequest = JSON.parse(
      String(recovered.requests[0]?.init?.body),
    );
    expect(pairAgainRequest).toMatchObject({ hwId });
    const recoveredCode = recovered.emulator.getState().pairingCode!;
    expect(await api.dashboard.pairByCode(recoveredCode)).toMatchObject({
      ok: true,
    });
    await recovered.timers.fire();

    const recoveredState = recovered.emulator.getState();
    expect(recoveredState.phase).toBe('ready');
    expect(recoveredState.hwId).toBe(hwId);
    expect(recoveredState.deviceId).toBe(deviceId);
    const newToken = createEmulatorRegistry(newStorage).get(hwId)!.token!;
    expect(newToken).toBeTruthy();
    expect(newToken).not.toBe(oldToken);

    // The existing Device row kept its identity, name, layouts and state.
    const after = (await api.deviceRecord(newToken))!;
    expect(after.id).toBe(before.id);
    expect(after.name).toBe('Kitchen');
    expect(await api.dashboard.deviceLayouts(deviceId)).toMatchObject([
      { layoutId: layout.id },
    ]);
    expect(after.mode).toBe('cycling');
    expect(after.badge).toBe(false);
    expect(after.createdAt).toEqual(before.createdAt);
    const rowsForHwId = (await api.dashboard.listDevices()).filter(
      (device) => device.hwId === hwId,
    );
    expect(rowsForHwId).toHaveLength(1);
    expect(rowsForHwId[0]?.id).toBe(deviceId);

    // The old browser's token is dead: its next poll gets 401 and re-pairs.
    expect(await api.deviceRecord(oldToken)).toBeNull();
    const oldPoll = await api.request('/api/v1/frame', {
      headers: { authorization: `Bearer ${oldToken}` },
    });
    expect(oldPoll.status).toBe(401);
    await original.timers.fire();
    expect(original.emulator.getState().log[1]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame',
      status: 401,
    });
    expect(original.emulator.getState().phase).toBe('pairing');

    // Reopening the recovered URL in the new browser resumes the same Device.
    recovered.emulator.stop();
    expect(emulatorEntryState(newStorage, hwId)).toBe('stored');
    const reloaded = openTab(api, { storage: newStorage, hwId });
    await reloaded.emulator.start();
    const reloadedState = reloaded.emulator.getState();
    expect(reloadedState.phase).toBe('ready');
    expect(reloadedState.deviceId).toBe(deviceId);
    expect(reloaded.requests.map((request) => request.url)).toEqual([
      '/api/v1/frame',
    ]);
  });

  it('pairs directly at the URL when a saved record exists with no token', async () => {
    const api = await harness();
    const storage = memoryStorage();
    const hwId = 'emu-tokenless';
    const registry = createEmulatorRegistry(storage, () => 12_345);
    expect(registry.ensure(hwId)).toMatchObject({ token: null });
    expect(emulatorEntryState(storage, hwId)).toBe('stored');

    const tab = openTab(api, { storage, hwId });
    await tab.emulator.start();

    const state = tab.emulator.getState();
    expect(state.phase).toBe('pairing');
    expect(state.hwId).toBe(hwId);
    expect(state.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(tab.requests.map((request) => request.url)).toEqual([PAIR_PATH]);
    expect(JSON.parse(String(tab.requests[0]?.init?.body))).toMatchObject({
      hwId,
    });
    expect(createEmulatorRegistry(storage).get(hwId)?.createdAt).toBe(12_345);
  });
});

describe('opening an emulator from the Devices page', () => {
  /** Opens, pairs and polls one emulator, returning its Device id. */
  async function pairedDevice(
    api: ApiHarness,
    storage: EmulatorStorage,
    hwId: string,
  ) {
    const tab = openTab(api, { storage, hwId });
    await tab.emulator.start();
    await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!);
    await tab.timers.fire();
    return { tab, deviceId: tab.emulator.getState().deviceId! };
  }

  it('resumes the same Device in a browser with no saved record, without a pairing code', async () => {
    const api = await harness();
    const hwId = 'emu-open';
    const { tab: original, deviceId } = await pairedDevice(
      api,
      memoryStorage(),
      hwId,
    );
    expect(await api.dashboard.rename(deviceId, 'Kitchen')).toBe(true);
    original.emulator.stop();

    // A browser that has never saved this emulator (another origin/profile):
    // the dashboard action pre-authorizes the same hwId and asks the page to
    // resume at once, so the first pairing post already returns the token.
    const freshStorage = memoryStorage();
    expect(emulatorEntryState(freshStorage, hwId)).toBe('unstored');
    expect(await api.dashboard.openEmulator(deviceId)).toBe(
      `/emulator/${hwId}?resume=1`,
    );

    const reopened = openTab(api, { storage: freshStorage, hwId });
    await reopened.emulator.start();

    const state = reopened.emulator.getState();
    expect(state.phase).toBe('ready');
    expect(state.pairingCode).toBeNull();
    expect(state.deviceId).toBe(deviceId);
    expect(state.frame).not.toBeNull();
    expect(
      state.log.map((entry) => `${entry.method} ${entry.path} ${entry.status}`),
    ).toEqual([
      'GET /api/v1/frame 200',
      'POST /api/v1/devices/pair 200',
    ]);
    expect(emulatorEntryState(freshStorage, hwId)).toBe('stored');
    expect(createEmulatorRegistry(freshStorage).get(hwId)).toMatchObject({
      hwId,
      deviceId,
    });

    const row = (await api.dashboard.listDevices()).find(
      (device) => device.id === deviceId,
    );
    expect(row?.name).toBe('Kitchen');
  });

  it('keeps the token when the browser already has a valid record, and does not leave a live auto-pair', async () => {
    const api = await harness();
    const hwId = 'emu-open-stored';
    const storage = memoryStorage();
    const { tab: original, deviceId } = await pairedDevice(api, storage, hwId);
    const originalToken = createEmulatorRegistry(storage).get(hwId)!.token!;
    original.emulator.stop();

    expect(await api.dashboard.openEmulator(deviceId)).toBe(
      `/emulator/${hwId}?resume=1`,
    );

    const reopened = openTab(api, { storage, hwId });
    await reopened.emulator.start();
    expect(reopened.emulator.getState().phase).toBe('ready');
    expect(reopened.requests.map((request) => request.url)).toEqual([
      '/api/v1/frame',
    ]);
    expect(createEmulatorRegistry(storage).get(hwId)?.token).toBe(
      originalToken,
    );

    // Once the short open window has lapsed, factory reset still requires a
    // real claim and shows a fresh pairing code.
    api.clock.advance(EMULATOR_OPEN_TTL_MS + 1_000);
    await reopened.emulator.factoryReset();
    const reset = reopened.emulator.getState();
    expect(reset.phase).toBe('pairing');
    expect(reset.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(reset.log[0]).toMatchObject({
      method: 'POST',
      path: PAIR_PATH,
      status: 202,
    });
  });

  it('returns no emulator href for hardware and browser display rows', async () => {
    const api = await harness();
    const dev = await api.deviceRecord(api.devToken);
    expect(await api.dashboard.openEmulator(dev!.id)).toBeNull();

    const display = {
      hwId: 'display-not-emulator',
      fw: 'display/0.1.0',
      panel: 'uc8179-800x480',
    } as const;
    const attempt = await api.pair(display);
    await api.dashboard.pairByCode(attempt.pairingCode!);
    const paired = await api.pair(display);
    expect(await api.dashboard.openEmulator(paired.deviceId!)).toBeNull();
  });
});

describe('emulator buttons', () => {
  /** Opens a paired tab: the pairing code claimed and the first frame drawn. */
  async function pairedTab(
    api: ApiHarness,
    options?: Parameters<typeof openTab>[1],
  ) {
    const tab = openTab(api, options);
    await tab.emulator.start();
    await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!);
    await tab.timers.fire();
    return tab;
  }

  it('drives Key1 and Key2 through POST /button and draws the returned frame', async () => {
    const api = await harness();
    const tab = await pairedTab(api);
    const pinned = Uint8Array.from(tab.emulator.getState().frame!.pixels);

    // Key1 (`next`) is a server call whose answer is the same pinned frame.
    await tab.emulator.pressKey('next');
    expect(tab.emulator.getState().log[0]).toMatchObject({
      method: 'POST',
      path: BUTTON_PATH,
      status: 200,
    });
    expect(tab.emulator.getState().frame!.pixels).toEqual(pinned);

    // Key2 (`mode`) flips to cycling, and the frame it draws carries the
    // cycling badge.
    await tab.emulator.pressKey('mode');
    const state = tab.emulator.getState();
    expect(state.log[0]).toMatchObject({
      method: 'POST',
      path: BUTTON_PATH,
      status: 200,
    });
    expect(state.frame!.format).toBe('gray2');
    expect(state.frame!.refresh).toBe('full');
    expect(state.frame!.pixels).not.toEqual(pinned);
    expect(state.frame!.pixels).toEqual(await cyclingFramePixels());
    expect(state.refreshCounts.full).toBe(3); // hello, next and mode
  });

  it('asks for a full gray frame when Key3 is pressed briefly', async () => {
    const api = await harness();
    const tab = await pairedTab(api);

    await tab.emulator.pressKey('full');

    const state = tab.emulator.getState();
    expect(state.log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame?full=1',
      status: 200,
    });
    expect(state.frame!.format).toBe('gray2');
    expect(state.frame!.refresh).toBe('full');
    expect(state.frame!.pixels).toEqual(await pinnedFramePixels());
  });

  it('ignores Key1 and Key2 while offline, but Key3 still refreshes', async () => {
    const api = await harness();
    const tab = await pairedTab(api);
    const pixels = Uint8Array.from(tab.emulator.getState().frame!.pixels);

    await tab.emulator.setOffline(true);
    await tab.timers.fire();
    await tab.timers.fire();
    expect(tab.emulator.getState().offlineBadge).toBe(true);

    const callsBefore = tab.emulator.getState().log.length;
    await tab.emulator.pressKey('next');
    await tab.emulator.pressKey('mode');

    // Nothing happened: no call, no new frame.
    expect(tab.emulator.getState().log.length).toBe(callsBefore);
    expect(tab.emulator.getState().frame!.pixels).toEqual(pixels);

    // Key3 still works: it asks for a full frame (which fails offline).
    await tab.emulator.pressKey('full');
    expect(tab.emulator.getState().log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame?full=1',
      status: 0,
      note: 'offline',
    });
  });

  it('factory-resets to pairing while keeping its hwId and saved record', async () => {
    const api = await harness();
    const storage = memoryStorage();
    const tab = await pairedTab(api, { storage, hwId: 'emu-reset' });
    expect(tab.emulator.getState().phase).toBe('ready');
    const deviceId = tab.emulator.getState().deviceId!;
    const before = createEmulatorRegistry(storage).get('emu-reset');
    expect(before?.token).toBeTruthy();
    expect(before?.deviceId).toBe(deviceId);
    expect(before?.etag).toBeTruthy();

    await tab.emulator.factoryReset();

    const state = tab.emulator.getState();
    expect(state.phase).toBe('pairing');
    expect(state.hwId).toBe('emu-reset');
    expect(state.deviceId).toBeNull();
    expect(state.frame).toBeNull();
    expect(state.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    // The old token is gone, so the emulator is posting a fresh pairing request
    // at the same URL with the same hwId.
    expect(state.log[0]).toMatchObject({
      method: 'POST',
      path: PAIR_PATH,
      status: 202,
    });
    const records = createEmulatorRegistry(storage);
    expect(records.list().map((record) => record.hwId)).toEqual(['emu-reset']);
    expect(records.get('emu-reset')).toMatchObject({
      hwId: 'emu-reset',
      token: null,
      deviceId: null,
      etag: null,
    });

    // Claiming the new code re-pairs the same Device row (same hwId).
    await api.dashboard.pairByCode(state.pairingCode!);
    await tab.timers.fire();
    expect(tab.emulator.getState().phase).toBe('ready');
    expect(tab.emulator.getState().deviceId).toBe(deviceId);
  });
});
