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
