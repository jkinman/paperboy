import { statusSchema, type PairRequest } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { DEV_DEVICE_ID } from '../src/db/seed';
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

const A_DEVICE = {
  hwId: 'hw-6a6b7c8d',
  fw: '0.1.0',
  panel: 'uc8179-800x480',
} as const;

async function codeOnScreen(api: ApiHarness): Promise<string> {
  const attempt = await api.pair(A_DEVICE);
  expect(attempt.status).toBe(202);
  expect(attempt.pairingCode).toBeDefined();
  return attempt.pairingCode!;
}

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

    const paired = await api.pair(A_DEVICE);
    expect(paired.status).toBe(200);

    const devices = await api.dashboard.listDevices();
    const added = devices.find((device) => device.id === paired.deviceId);
    expect(added).toBeDefined();
    expect(added!.name).toBe('New device');
    expect(added!.lastSeenAt).toBeNull();

    const frame = await api.device({ token: paired.token! }).getFrame();
    expect(frame.status).toBe(200);
  });

  it('names a paired browser display New device like any other, and lets it be renamed', async () => {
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
    expect(added!.name).toBe('New device');

    expect(await api.dashboard.rename(paired.deviceId!, 'Kitchen')).toBe(true);
    const renamed = (await api.dashboard.listDevices()).find(
      (device) => device.id === paired.deviceId,
    );
    expect(renamed!.name).toBe('Kitchen');
  });

  it('keeps the New device default for every kind, legacy display- hardware included', async () => {
    const api = await harness();
    for (const request of [
      A_DEVICE,
      { hwId: 'emu-6a6b7c8d', fw: 'emulator/0.1.0', panel: 'uc8179-800x480' },
      { hwId: 'display-by-hwid', fw: '0.1.0', panel: 'uc8179-800x480' },
      { hwId: 'custom-hw', fw: 'display/0.1.0', panel: 'uc8179-800x480' },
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

  it('derives the legacy browser-display kind from a display- hwId or display/ firmware', async () => {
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
  it('labels legacy browser displays and emulators, hides hardware telemetry, and keeps status and controls data', async () => {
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

    expect(displayRow.kindLabel).toBe('Browser display (legacy)');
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
    expect(emulatorRow.emulatorHref).toBe('/emulator');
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
