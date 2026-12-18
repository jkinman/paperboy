/**
 * Status reports and offline marking (ticket #13, protocol/SPEC.md → Status
 * body, web/SPEC.md → Dashboard screens → Devices).
 *
 * The seam is the device API plus the Devices page's own list action, exactly
 * as the testing decisions describe: a test acts as a device (it posts a status
 * report like the firmware does), then reads the page's device list back and
 * observes what the owner would see. Time comes from the injected fake clock,
 * so "three missed polls" and a quiet-hours-long sleep are deterministic.
 */

import { statusSchema, type Status } from 'protocol';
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

/** A valid wake-run-sleep status report, as `POST /status` carries it. */
const STATUS: Status = statusSchema.parse({
  fw: '0.2.0',
  awakeMs: 4200,
  wakes: 137,
  resetReason: 'power-on',
  rssi: -58,
  heapFree: 184_320,
  refreshCounts: { full: 12, fast: 40, partial: 96 },
  batteryMv: 3968,
  lastError: 'wifi: disconnected',
  log: ['wake: timer 60s', 'frame: 304 untouched'],
});

/** The interval the server sends a healthy device (protocol v1). */
const DEFAULT_POLL_SECONDS = 60;

/** The Devices page's row for one device, as the owner watches it. */
async function summary(api: ApiHarness, id: string) {
  const devices = await api.dashboard.listDevices();
  const found = devices.find((device) => device.id === id);
  if (found === undefined) {
    throw new Error(`no device ${id} in the list`);
  }
  return found;
}

function postStatus(
  api: ApiHarness,
  body: unknown,
  token: string = api.devToken,
): Promise<Response> {
  return api.request('/api/v1/status', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('POST /api/v1/status', () => {
  it('accepts a valid status report with a 204', async () => {
    const api = await harness();

    const response = await postStatus(api, STATUS);

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  });

  it('rejects a body that does not match the status shape with a 400', async () => {
    const api = await harness();

    // Missing everything but `fw`.
    expect((await postStatus(api, { fw: '0.2.0' })).status).toBe(400);
    // Wrong type for a known field.
    expect((await postStatus(api, { ...STATUS, rssi: 'strong' })).status).toBe(
      400,
    );
    // Not JSON at all.
    expect((await postStatus(api, 'not json')).status).toBe(400);
  });

  it('rejects a report from a device the server does not know', async () => {
    const api = await harness();

    const response = await postStatus(api, STATUS, 'a-forged-token');

    expect(response.status).toBe(401);
  });
});

describe('the Devices page shows each device status', () => {
  it('surfaces the last report the device sent', async () => {
    const api = await harness();

    await api.device().reportStatus(STATUS);

    const device = await summary(api, DEV_DEVICE_ID);
    expect(device.status).toMatchObject(STATUS);
    expect(device.lastStatusAt?.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('shows a device online while it keeps polling, and offline after three missed polls', async () => {
    const api = await harness();

    await api.device().getFrame();
    expect((await summary(api, DEV_DEVICE_ID)).online).toBe(true);

    // Three poll intervals pass without a poll: the device has missed three.
    api.clock.advance(3 * DEFAULT_POLL_SECONDS * 1000 + 1_000);
    expect((await summary(api, DEV_DEVICE_ID)).online).toBe(false);

    // Polling again brings it straight back.
    await api.device().getFrame();
    expect((await summary(api, DEV_DEVICE_ID)).online).toBe(true);
  });

  it('does not go offline while the device sleeps through a quiet-hours interval', async () => {
    const api = await harness();
    await api.device().getFrame();

    // A quiet-hours wake tells the device to sleep for hours (#16). The server
    // remembers that interval, so a long sleep is not mistaken for a dead unit.
    const quietHoursSeconds = 8 * 60 * 60;
    await api.setNextPollInterval(api.devToken, quietHoursSeconds);

    api.clock.advance(60 * 60 * 1000);
    expect((await summary(api, DEV_DEVICE_ID)).online).toBe(true);

    // Past three quiet-hours sleeps it is genuinely gone.
    api.clock.advance(3 * quietHoursSeconds * 1000);
    expect((await summary(api, DEV_DEVICE_ID)).online).toBe(false);
  });

  it('never shows a device that has not polled yet as online', async () => {
    const api = await harness();

    const device = await summary(api, DEV_DEVICE_ID);

    expect(device.lastSeenAt).toBeNull();
    expect(device.online).toBe(false);
    expect(device.status).toBeNull();
  });
});
