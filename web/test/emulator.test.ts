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

import {
  EMULATOR_FW,
  BUTTON_PATH,
  PAIR_PATH,
  createEmulator,
  memoryStorage,
} from '../src/emulator/device';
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

/**
 * Opens a tab: an emulator with its own per-tab storage and timers, fetching
 * through the real route handlers in process. Two tabs share no state, exactly
 * as two browser tabs share no session storage.
 */
function openTab(api: ApiHarness) {
  const storage = memoryStorage();
  const timers = createFakeTimers();
  return {
    storage,
    timers,
    emulator: createEmulator({
      storage,
      timers,
      fetch: (input, init) => api.request(input, init),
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

  it('pairs two tabs as two separate devices', async () => {
    const api = await harness();
    const alpha = openTab(api);
    const beta = openTab(api);
    await alpha.emulator.start();
    await beta.emulator.start();

    // Two tabs have two hardware ids, so they are two units with two codes.
    expect(alpha.emulator.getState().hwId).not.toBe(beta.emulator.getState().hwId);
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

    const listed = (await api.dashboard.listDevices()).map((device) => device.id);
    expect(listed).toEqual(expect.arrayContaining([idAlpha, idBeta]));
  });

  it('keeps its device when the same tab reloads', async () => {
    const api = await harness();
    const first = openTab(api);
    await first.emulator.start();
    await api.dashboard.pairByCode(first.emulator.getState().pairingCode!);
    await first.timers.fire();
    const deviceId = first.emulator.getState().deviceId!;
    first.emulator.stop();

    // A reload is the same tab: the same storage, a fresh page.
    const timers = createFakeTimers();
    const reloaded = createEmulator({
      storage: first.storage,
      timers,
      fetch: (input, init) => api.request(input, init),
    });
    await reloaded.start();

    const state = reloaded.getState();
    expect(state.phase).toBe('ready');
    expect(state.deviceId).toBe(deviceId);
    // It went straight to polling; a paired tab never pairs again.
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

describe('emulator buttons', () => {
  /** Opens a paired tab: the pairing code claimed and the first frame drawn. */
  async function pairedTab(api: ApiHarness) {
    const tab = openTab(api);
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

  it('returns the tab to pairing when Key3 is held (factory reset)', async () => {
    const api = await harness();
    const tab = await pairedTab(api);
    expect(tab.emulator.getState().phase).toBe('ready');

    await tab.emulator.factoryReset();

    const state = tab.emulator.getState();
    expect(state.phase).toBe('pairing');
    expect(state.deviceId).toBeNull();
    expect(state.frame).toBeNull();
    expect(state.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    // The old token is gone, so the tab is posting a fresh pairing request.
    expect(state.log[0]).toMatchObject({
      method: 'POST',
      path: PAIR_PATH,
      status: 202,
    });
    expect(tab.storage.get('paperboy.emulator.token')).toBeNull();
  });
});
