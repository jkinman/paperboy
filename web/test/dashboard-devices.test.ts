/**
 * The Devices page's pair-by-code (ticket #6, web/SPEC.md → Dashboard screens →
 * Devices, web/SPEC.md → Testing Decisions).
 *
 * The seam is the dashboard's own action, exercised the way the spec says: the
 * owner's action runs against the real module and database, then the test acts
 * as the device — it posts its waiting code, collects its token and polls a
 * frame — and finally reads the page's device list back. Nothing reaches into
 * the database directly.
 */

import { statusSchema, type PairRequest } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { DEV_DEVICE_ID } from '../src/db/seed';
import { hashToken } from '../src/device/tokens';
import { createApiHarness, type ApiHarness } from './api-harness';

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

/** A fresh unit asking to pair, with firmware and the only panel v1 allows. */
const A_DEVICE = {
  hwId: 'hw-6a6b7c8d',
  fw: '0.1.0',
  panel: 'uc8179-800x480',
} as const;

/** Posts as a waiting device and returns the code it is showing. */
async function codeOnScreen(api: ApiHarness): Promise<string> {
  const attempt = await api.pair(A_DEVICE);
  expect(attempt.status).toBe(202);
  expect(attempt.pairingCode).toBeDefined();
  return attempt.pairingCode!;
}

/** Pairs a fresh device through the dashboard and returns its credential. */
async function pairDevice(
  api: ApiHarness,
  request: PairRequest,
): Promise<{ readonly deviceId: string; readonly token: string }> {
  const attempt = await api.pair(request);
  expect(attempt.status).toBe(202);
  expect(await api.dashboard.pairByCode(attempt.pairingCode!)).toMatchObject({
    ok: true,
  });
  const paired = await api.pair(request);
  expect(paired.status).toBe(200);
  return { deviceId: paired.deviceId!, token: paired.token! };
}

/** A status report with hardware-looking telemetry plus a log line. */
const REPORTED_STATUS = statusSchema.parse({
  fw: '0.2.0',
  awakeMs: 4200,
  wakes: 137,
  resetReason: 'power-on',
  rssi: -58,
  heapFree: 184_320,
  refreshCounts: { full: 12, fast: 40, partial: 96 },
  batteryMv: 3968,
  lastError: 'wifi: disconnected',
  log: ['wake: timer 60s'],
});

describe('Devices page: pair by code', () => {
  it('lists the devices the server already knows', async () => {
    const api = await harness();

    const devices = await api.dashboard.listDevices();

    expect(devices.map((device) => device.id)).toContain(DEV_DEVICE_ID);
  });

  it('claims a device from the code it shows, and it then appears in the list', async () => {
    const api = await harness();
    const code = await codeOnScreen(api);

    expect(await api.dashboard.pairByCode(code)).toMatchObject({ ok: true });

    // The row (and hashed token) is minted when the device collects on its next
    // post, so only now does the device exist to be listed.
    const paired = await api.pair(A_DEVICE);
    expect(paired.status).toBe(200);

    const devices = await api.dashboard.listDevices();
    const added = devices.find((device) => device.id === paired.deviceId);
    expect(added).toBeDefined();
    expect(added!.name).toBe('New device');
    expect(added!.lastSeenAt).toBeNull();

    // The token the device collected actually polls a frame.
    const frame = await api.device({ token: paired.token! }).getFrame();
    expect(frame.status).toBe(200);
  });

  it('names a paired browser display Browser display and lets it be renamed', async () => {
    const api = await harness();
    const display = {
      hwId: 'display-6a6b7c8d',
      fw: 'display/0.1.0',
      panel: 'uc8179-800x480',
    } as const;

    const attempt = await api.pair(display);
    expect(attempt.status).toBe(202);
    expect(await api.dashboard.pairByCode(attempt.pairingCode!)).toMatchObject(
      { ok: true },
    );
    const paired = await api.pair(display);
    expect(paired.status).toBe(200);

    const devices = await api.dashboard.listDevices();
    const added = devices.find((device) => device.id === paired.deviceId);
    expect(added!.name).toBe('Browser display');

    expect(await api.dashboard.rename(paired.deviceId!, 'Kitchen')).toBe(true);
    const renamed = (await api.dashboard.listDevices()).find(
      (device) => device.id === paired.deviceId,
    );
    expect(renamed!.name).toBe('Kitchen');
  });

  it('names a browser display by its firmware or hardware-id prefix', async () => {
    const api = await harness();
    for (const request of [
      { hwId: 'custom-hw', fw: 'display/0.1.0', panel: 'uc8179-800x480' },
      { hwId: 'display-by-hwid', fw: '0.1.0', panel: 'uc8179-800x480' },
    ] as const) {
      const attempt = await api.pair(request);
      await api.dashboard.pairByCode(attempt.pairingCode!);
      const paired = await api.pair(request);
      const added = (await api.dashboard.listDevices()).find(
        (device) => device.id === paired.deviceId,
      );
      expect(added!.name).toBe('Browser display');
    }
  });

  it('keeps the New device default for hardware and emulator pairing', async () => {
    const api = await harness();
    for (const request of [
      A_DEVICE,
      { hwId: 'emu-6a6b7c8d', fw: 'emulator/0.1.0', panel: 'uc8179-800x480' },
    ] as const) {
      const attempt = await api.pair(request);
      await api.dashboard.pairByCode(attempt.pairingCode!);
      const paired = await api.pair(request);
      const added = (await api.dashboard.listDevices()).find(
        (device) => device.id === paired.deviceId,
      );
      expect(added!.name).toBe('New device');
    }
  });

  it('accepts a code typed in lower case and with stray spaces', async () => {
    const api = await harness();
    const code = await codeOnScreen(api);

    const typed = ` ${code.toLowerCase()} `;
    expect(await api.dashboard.pairByCode(typed)).toMatchObject({ ok: true });

    const paired = await api.pair(A_DEVICE);
    expect(paired.status).toBe(200);
  });

  it('rejects a code that is not six characters, without claiming anything', async () => {
    const api = await harness();

    expect(await api.dashboard.pairByCode('ABC')).toMatchObject({
      ok: false,
      reason: 'invalid',
    });
    expect(await api.dashboard.pairByCode('not a code')).toMatchObject({
      ok: false,
      reason: 'invalid',
    });
  });

  it('reports an unknown code as an error', async () => {
    const api = await harness();

    expect(await api.dashboard.pairByCode('ZZZZZZ')).toMatchObject({
      ok: false,
      reason: 'unknown',
    });
  });

  it('reports a code that has expired', async () => {
    const api = await harness();
    const code = await codeOnScreen(api);
    api.clock.advance(15 * 60 * 1000 + 1_000);

    expect(await api.dashboard.pairByCode(code)).toMatchObject({
      ok: false,
      reason: 'expired',
    });
  });

  it('reports a code that was already claimed', async () => {
    const api = await harness();
    const code = await codeOnScreen(api);
    await api.dashboard.pairByCode(code);

    expect(await api.dashboard.pairByCode(code)).toMatchObject({
      ok: false,
      reason: 'claimed',
    });
  });
});

describe('Devices page: Device kind', () => {
  it('leaves hardware Devices as hardware', async () => {
    const api = await harness();

    const seeded = (await api.dashboard.listDevices()).find(
      (device) => device.id === DEV_DEVICE_ID,
    );

    expect(seeded!.kind).toBe('hardware');
  });

  it('derives Browser display from a display- hwId or display/ firmware', async () => {
    const api = await harness();
    const byHwId = await pairDevice(api, {
      hwId: 'display-kind-by-hwid',
      fw: '0.1.0',
      panel: 'uc8179-800x480',
    });
    const byFw = await pairDevice(api, {
      hwId: 'custom-display',
      fw: 'display/0.1.0',
      panel: 'uc8179-800x480',
    });
    expect(
      await api
        .device({ token: byFw.token })
        .reportStatus({ ...REPORTED_STATUS, fw: 'display/0.1.0' }),
    ).toBe(204);

    const devices = await api.dashboard.listDevices();
    for (const id of [byHwId.deviceId, byFw.deviceId]) {
      expect(devices.find((device) => device.id === id)!.kind).toBe(
        'browser-display',
      );
    }
  });

  it('derives Emulator from an emu- hwId or emulator/ firmware', async () => {
    const api = await harness();
    const byHwId = await pairDevice(api, {
      hwId: 'emu-kind-by-hwid',
      fw: '0.1.0',
      panel: 'uc8179-800x480',
    });
    const byFw = await pairDevice(api, {
      hwId: 'custom-emulator',
      fw: 'emulator/0.1.0',
      panel: 'uc8179-800x480',
    });
    expect(
      await api
        .device({ token: byFw.token })
        .reportStatus({ ...REPORTED_STATUS, fw: 'emulator/0.1.0' }),
    ).toBe(204);

    const devices = await api.dashboard.listDevices();
    for (const id of [byHwId.deviceId, byFw.deviceId]) {
      expect(devices.find((device) => device.id === id)!.kind).toBe('emulator');
    }
  });
});

describe('Devices page: browser Device presentation', () => {
  it('labels browser displays and emulators, hides hardware telemetry, and keeps status and controls data', async () => {
    const api = await harness();
    const display = await pairDevice(api, {
      hwId: 'display-presentation',
      fw: 'display/0.1.0',
      panel: 'uc8179-800x480',
    });
    const emulator = await pairDevice(api, {
      hwId: 'emu-presentation',
      fw: 'emulator/0.1.0',
      panel: 'uc8179-800x480',
    });
    const { batteryMv: _battery, ...withoutBattery } = REPORTED_STATUS;
    expect(
      await api
        .device({ token: display.token })
        .reportStatus({ ...withoutBattery, fw: 'display/0.1.0' }),
    ).toBe(204);
    expect(
      await api
        .device({ token: emulator.token })
        .reportStatus({ ...REPORTED_STATUS, fw: 'emulator/0.1.0' }),
    ).toBe(204);
    expect((await api.device({ token: display.token }).getFrame()).status).toBe(
      200,
    );
    expect(
      (await api.device({ token: emulator.token }).getFrame()).status,
    ).toBe(200);

    const devices = await api.dashboard.listDevices();
    const displayRow = devices.find(
      (device) => device.id === display.deviceId,
    )!;
    const emulatorRow = devices.find(
      (device) => device.id === emulator.deviceId,
    )!;

    expect(displayRow.kindLabel).toBe('Browser display');
    expect(displayRow.showsHardwareTelemetry).toBe(false);
    expect(displayRow.online).toBe(true);
    expect(displayRow.lastSeenAt).not.toBeNull();
    expect(displayRow.status).toMatchObject({
      fw: 'display/0.1.0',
      refreshCounts: { full: 12, fast: 40, partial: 96 },
      lastError: 'wifi: disconnected',
      log: ['wake: timer 60s'],
    });
    expect(displayRow.emulatorHref).toBeNull();

    expect(emulatorRow.kindLabel).toBe('Emulator');
    expect(emulatorRow.showsHardwareTelemetry).toBe(false);
    expect(emulatorRow.online).toBe(true);
    expect(emulatorRow.lastSeenAt).not.toBeNull();
    expect(emulatorRow.status).toMatchObject({
      fw: 'emulator/0.1.0',
      refreshCounts: { full: 12, fast: 40, partial: 96 },
      lastError: 'wifi: disconnected',
      log: ['wake: timer 60s'],
    });
    expect(emulatorRow.emulatorHref).toBe('/emulator/emu-presentation');
  });

  it('keeps hardware rows unlabelled with full telemetry and no emulator link', async () => {
    const api = await harness();
    expect(await api.device().reportStatus(REPORTED_STATUS)).toBe(204);

    const hardware = (await api.dashboard.listDevices()).find(
      (device) => device.id === DEV_DEVICE_ID,
    )!;

    expect(hardware.kindLabel).toBeNull();
    expect(hardware.showsHardwareTelemetry).toBe(true);
    expect(hardware.emulatorHref).toBeNull();
    expect(hardware.status).toEqual(REPORTED_STATUS);
  });
});

describe('Devices page: Open in browser', () => {
  it('mints one view link and returns its /display/<id> URL with the token in the fragment', async () => {
    const api = await harness();

    const href = await api.dashboard.openInBrowser(DEV_DEVICE_ID);

    expect(href).not.toBeNull();
    const links = await api.viewLinks.list(DEV_DEVICE_ID);
    expect(links).toHaveLength(1);

    const token = href!.slice(href!.indexOf('#k=') + 3);
    expect(hashToken(token)).toBe(links[0]!.tokenHash);
    expect((await api.view(token).getFrame()).status).toBe(200);
  });

  it('returns null for a device that is not there and mints nothing', async () => {
    const api = await harness();

    expect(await api.dashboard.openInBrowser('no-such-device')).toBeNull();
    expect(await api.viewLinks.list('no-such-device')).toHaveLength(0);
  });
});

describe('Devices page: view links in the list', () => {
  it("carries each device's links, oldest first, with created and used times and no token hash", async () => {
    const api = await harness();
    const first = await api.viewLinks.mint(DEV_DEVICE_ID);
    api.clock.advance(60_000);
    const second = await api.viewLinks.mint(DEV_DEVICE_ID);
    await api.view(second.token).getFrame();

    const device = (await api.dashboard.listDevices()).find(
      (row) => row.id === DEV_DEVICE_ID,
    )!;

    expect(device.viewLinks.map((link) => link.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(device.viewLinks[0]).toMatchObject({
      id: first.id,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      lastUsedAt: null,
    });
    expect(device.viewLinks[1]).toMatchObject({
      id: second.id,
      createdAt: new Date('2026-01-01T00:01:00.000Z'),
      lastUsedAt: new Date('2026-01-01T00:01:00.000Z'),
    });
    // The plaintext token and its hash never leave the store.
    expect(device.viewLinks[0]).not.toHaveProperty('tokenHash');
  });

  it('has an empty list for a device with no links', async () => {
    const api = await harness();

    const device = (await api.dashboard.listDevices()).find(
      (row) => row.id === DEV_DEVICE_ID,
    )!;

    expect(device.viewLinks).toEqual([]);
  });
});
