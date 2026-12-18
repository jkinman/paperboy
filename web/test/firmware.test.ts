/**
 * Firmware updates (ticket #26, protocol/SPEC.md → Endpoints → `GET /firmware`,
 * → Frame response headers → `X-Paperboy-Fw`; ADR 0009).
 *
 * The seam is the device API: a test acts as a device — it reports its firmware
 * with `POST /status`, polls a frame and checks for an update at
 * `GET /firmware?v=` — and as the owner, registering the one release the server
 * offers through the harness. The registered release is injected and the clock
 * is fake, so every case is deterministic and no network is touched.
 */

import { statusSchema, type Status } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import type { FirmwareRelease } from '../src/firmware/firmware';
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

/** The one release the owner has registered (a fixed SHA-256 of a built image). */
const RELEASE: FirmwareRelease = {
  version: '0.3.0',
  sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  url: 'https://firmware.paperboy.test/paperboy-0.3.0.bin',
};

/** A valid wake-run-sleep status report from a device running `fw`. */
function statusOn(fw: string): Status {
  return statusSchema.parse({
    fw,
    awakeMs: 4200,
    wakes: 137,
    resetReason: 'power-on',
    rssi: -58,
    heapFree: 184_320,
    refreshCounts: { full: 12, fast: 40, partial: 96 },
  });
}

describe('GET /api/v1/firmware', () => {
  it('redirects an older device to the release, with its SHA-256', async () => {
    const api = await harness({ firmwareRelease: RELEASE });

    const response = await api.device().checkFirmware('0.2.0');

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(RELEASE.url);
    expect(response.headers.get('x-paperboy-sha256')).toBe(RELEASE.sha256);
    expect(await response.text()).toBe('');
  });

  it('answers 204 when the device already has the latest version', async () => {
    const api = await harness({ firmwareRelease: RELEASE });

    const response = await api.device().checkFirmware(RELEASE.version);

    expect(response.status).toBe(204);
  });

  it('answers 204 when the device is newer than the latest release', async () => {
    const api = await harness({ firmwareRelease: RELEASE });

    expect((await api.device().checkFirmware('0.4.0')).status).toBe(204);
  });

  it('orders versions numerically, not as strings', async () => {
    const api = await harness({
      firmwareRelease: { ...RELEASE, version: '0.10.0' },
    });

    expect((await api.device().checkFirmware('0.9.0')).status).toBe(302);
    expect((await api.device().checkFirmware('0.10.0')).status).toBe(204);
  });

  it('answers 204 when the server has no release to offer', async () => {
    const api = await harness();

    expect((await api.device().checkFirmware('0.2.0')).status).toBe(204);
  });

  it('rejects a check with no token or with an unknown token', async () => {
    const api = await harness({ firmwareRelease: RELEASE });

    expect((await api.request('/api/v1/firmware?v=0.2.0')).status).toBe(401);
    expect(
      (await api.device({ token: 'a-forged-token' }).checkFirmware('0.2.0'))
        .status,
    ).toBe(401);
  });
});

describe('frames advertise a newer firmware', () => {
  it('carries X-Paperboy-Fw when the device is behind', async () => {
    const api = await harness({ firmwareRelease: RELEASE });
    await api.device().reportStatus(statusOn('0.2.0'));

    const frame = await api.device().getFrame();

    expect(frame.status).toBe(200);
    expect(frame.headers.get('x-paperboy-fw')).toBe(RELEASE.version);
  });

  it('does not advertise it when the device is already current', async () => {
    const api = await harness({ firmwareRelease: RELEASE });
    await api.device().reportStatus(statusOn(RELEASE.version));

    const frame = await api.device().getFrame();

    expect(frame.headers.get('x-paperboy-fw')).toBeNull();
  });

  it('does not advertise it when the device is newer', async () => {
    const api = await harness({ firmwareRelease: RELEASE });
    await api.device().reportStatus(statusOn('0.4.0'));

    const frame = await api.device().getFrame();

    expect(frame.headers.get('x-paperboy-fw')).toBeNull();
  });

  it('does not advertise it before the device has reported a version', async () => {
    const api = await harness({ firmwareRelease: RELEASE });

    const frame = await api.device().getFrame();

    expect(frame.headers.get('x-paperboy-fw')).toBeNull();
  });

  it('does not advertise it when no release is registered', async () => {
    const api = await harness();
    await api.device().reportStatus(statusOn('0.2.0'));

    const frame = await api.device().getFrame();

    expect(frame.headers.get('x-paperboy-fw')).toBeNull();
  });

  it('advertises it on a 304 poll too', async () => {
    const api = await harness({ firmwareRelease: RELEASE });
    const first = await api.device().getFrame();
    await api.device().reportStatus(statusOn('0.2.0'));

    const again = await api.device().getFrame({
      ifNoneMatch: first.etag ?? undefined,
    });

    expect(again.status).toBe(304);
    expect(again.headers.get('x-paperboy-fw')).toBe(RELEASE.version);
  });
});
