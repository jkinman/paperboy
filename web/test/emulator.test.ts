import { readFile } from 'node:fs/promises';

import { HEADERS, unpackGray2 } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import {
  BUTTON_PATH,
  EMULATOR_CREDENTIAL_KEYS,
  EMULATOR_HW_ID_KEY,
  PAIR_PATH,
  createEmulator,
  emulatorHwId,
  memoryStorage,
  type EmulatorStorage,
} from '../src/emulator/device';
import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeTimers } from './fake-timers';

const open: ApiHarness[] = [];

const PINNED_FRAME_GOLDEN = new URL(
  './golden-frames/badge-pinned.gray2',
  import.meta.url,
);

async function pinnedFramePixels(): Promise<Uint8Array> {
  return unpackGray2(new Uint8Array(await readFile(PINNED_FRAME_GOLDEN)));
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

function openTab(
  api: ApiHarness,
  options: {
    readonly storage?: EmulatorStorage;
    readonly hwId?: string;
  } = {},
) {
  const storage = options.storage ?? memoryStorage();
  if (options.hwId !== undefined) {
    storage.set(EMULATOR_HW_ID_KEY, options.hwId);
  }
  const timers = createFakeTimers();
  const requests: {
    readonly url: string;
    readonly init: RequestInit | undefined;
  }[] = [];
  return {
    storage,
    timers,
    requests,
    emulator: createEmulator({
      storage,
      timers,
      fetch: (input, init) => {
        requests.push({ url: input, init });
        return api.request(input, init);
      },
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

describe('the emulator device', () => {
  it('mints one hardware id per browser, stores it, and shows a pairing code', async () => {
    const api = await harness();
    const tab = openTab(api);

    await tab.emulator.start();

    const state = tab.emulator.getState();
    expect(state.phase).toBe('pairing');
    expect(state.hwId).toMatch(/^emu-/);
    expect(state.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(state.pairingExpiresS).toBeGreaterThan(0);
    expect(state.frame).toBeNull();
    expect(tab.timers.pendingMs).toBe(5_000);
    expect(tab.storage.get(EMULATOR_HW_ID_KEY)).toBe(state.hwId);

    const pairRequest = tab.requests[0]!;
    expect(pairRequest.url).toBe(PAIR_PATH);
    expect(JSON.parse(String(pairRequest.init?.body))).toMatchObject({
      hwId: state.hwId,
      fw: 'emulator/0.1.0',
    });
  });

  it('pairs with a code and draws the real frame once claimed', async () => {
    const api = await harness();
    const tab = openTab(api, { hwId: 'emu-claimed' });
    await tab.emulator.start();

    expect(
      await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!),
    ).toMatchObject({ ok: true });
    await tab.timers.fire();

    const state = tab.emulator.getState();
    expect(state.phase).toBe('ready');
    expect(state.deviceId).toBeTruthy();
    expect(state.pairingCode).toBeNull();
    expect(state.frame!.format).toBe('gray2');
    expect(state.frame!.refresh).toBe('full');
    expect(state.frame!.pixels).toEqual(await pinnedFramePixels());
    expect(state.nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);

    expect(tab.storage.get(EMULATOR_CREDENTIAL_KEYS.token)).toBeTruthy();
    expect(tab.storage.get(EMULATOR_CREDENTIAL_KEYS.deviceId)).toBe(
      state.deviceId,
    );
    expect(tab.storage.get(EMULATOR_CREDENTIAL_KEYS.etag)).toBeTruthy();
  });

  it('resumes the same device when the page is reloaded', async () => {
    const api = await harness();
    const storage = memoryStorage();
    const first = openTab(api, { storage, hwId: 'emu-reload' });
    await first.emulator.start();
    await api.dashboard.pairByCode(first.emulator.getState().pairingCode!);
    await first.timers.fire();
    const deviceId = first.emulator.getState().deviceId!;
    first.emulator.stop();

    const reloaded = openTab(api, { storage });
    await reloaded.emulator.start();

    const state = reloaded.emulator.getState();
    expect(state.phase).toBe('ready');
    expect(state.hwId).toBe('emu-reload');
    expect(state.deviceId).toBe(deviceId);
    expect(reloaded.requests.map((request) => request.url)).toEqual([
      '/api/v1/frame',
    ]);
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
});

describe('the emulator keys', () => {
  async function pairedTab(api: ApiHarness, hwId: string) {
    const tab = openTab(api, { hwId });
    await tab.emulator.start();
    await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!);
    await tab.timers.fire();
    return tab;
  }

  it('sends Key1 and Key2 through POST /button and Key3 as a full frame poll', async () => {
    const api = await harness();
    const tab = await pairedTab(api, 'emu-keys');

    await tab.emulator.pressKey('next');
    expect(tab.requests[tab.requests.length - 1]!.url).toBe(BUTTON_PATH);

    await tab.emulator.pressKey('mode');
    expect(tab.requests[tab.requests.length - 1]!.url).toBe(BUTTON_PATH);

    await tab.emulator.pressKey('full');
    expect(tab.requests[tab.requests.length - 1]!.url).toBe(
      '/api/v1/frame?full=1',
    );
  });
});

describe('resetting the emulator', () => {
  it('forgets the emulator and starts a fresh pairing', async () => {
    const api = await harness();
    const tab = openTab(api, { hwId: 'emu-reset' });
    await tab.emulator.start();
    await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!);
    await tab.timers.fire();
    const deviceId = tab.emulator.getState().deviceId!;

    await tab.emulator.reset();

    const state = tab.emulator.getState();
    expect(state.phase).toBe('pairing');
    expect(state.hwId).toMatch(/^emu-/);
    expect(state.hwId).not.toBe('emu-reset');
    expect(state.deviceId).toBeNull();
    expect(state.frame).toBeNull();
    expect(state.pairingCode).toMatch(/^[A-Z0-9]{6}$/);
    expect(tab.storage.get(EMULATOR_CREDENTIAL_KEYS.token)).toBeNull();
    expect(tab.storage.get(EMULATOR_HW_ID_KEY)).toBe(state.hwId);

    await api.dashboard.pairByCode(state.pairingCode!);
    await tab.timers.fire();
    expect(tab.emulator.getState().phase).toBe('ready');
    expect(tab.emulator.getState().deviceId).not.toBe(deviceId);
  });
});

describe('opening an emulator from the Devices page', () => {
  it('returns the single /emulator route for an emulator row', async () => {
    const api = await harness();
    const tab = openTab(api, { hwId: 'emu-open' });
    await tab.emulator.start();
    await api.dashboard.pairByCode(tab.emulator.getState().pairingCode!);
    await tab.timers.fire();
    const deviceId = tab.emulator.getState().deviceId!;
    tab.emulator.stop();

    expect(await api.dashboard.openEmulator(deviceId)).toBe('/emulator');

    const reopened = openTab(api, { storage: tab.storage });
    await reopened.emulator.start();
    expect(reopened.emulator.getState().phase).toBe('ready');
    expect(reopened.emulator.getState().deviceId).toBe(deviceId);
    expect(reopened.requests.map((request) => request.url)).toEqual([
      '/api/v1/frame',
    ]);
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

describe('emulator browser storage', () => {
  it('mints and remembers one hardware id in browser storage', () => {
    const storage = memoryStorage();
    const first = emulatorHwId(storage);
    const second = emulatorHwId(storage);

    expect(first).toMatch(/^emu-/);
    expect(second).toBe(first);
    expect(storage.get(EMULATOR_HW_ID_KEY)).toBe(first);
  });
});
