/**
 * Device management actions (ticket #14, web/SPEC.md → Dashboard screens →
 * Devices, → Testing Decisions).
 *
 * The seam is the dashboard module plus the device API, exactly as the spec
 * says: each test invokes the owner's action, then acts as the device — it
 * polls a frame, or reports its status — and observes what the device and the
 * page see. Nothing reaches into the database directly.
 */

import { statusSchema, type Status } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { DEV_DEVICE_ID } from '../src/db/seed';
import { createApiHarness, type ApiHarness } from './api-harness';
import { gradientLayout } from './fixtures';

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
});

/** The Devices page's row for one device, as the owner watches it. */
async function summary(api: ApiHarness, id: string) {
  const devices = await api.dashboard.listDevices();
  const found = devices.find((device) => device.id === id);
  if (found === undefined) {
    throw new Error(`no device ${id} in the list`);
  }
  return found;
}

describe('Devices page: rename', () => {
  it('renames a device and the new name is what the list shows', async () => {
    const api = await harness();

    expect(await api.dashboard.rename(DEV_DEVICE_ID, 'Desk')).toBe(true);

    expect((await summary(api, DEV_DEVICE_ID)).name).toBe('Desk');

    // The device under that name still polls: the rename touched only the label.
    expect((await api.device().getFrame()).status).toBe(200);
  });

  it('trims a name typed on a phone, and refuses a blank one', async () => {
    const api = await harness();

    expect(await api.dashboard.rename(DEV_DEVICE_ID, '  Kitchen  ')).toBe(true);
    expect((await summary(api, DEV_DEVICE_ID)).name).toBe('Kitchen');

    expect(await api.dashboard.rename(DEV_DEVICE_ID, '   ')).toBe(false);
    expect((await summary(api, DEV_DEVICE_ID)).name).toBe('Kitchen');
  });

  it('does not rename a device that is not there', async () => {
    const api = await harness();

    expect(await api.dashboard.rename('no-such-device', 'Ghost')).toBe(false);
  });
});

describe('Devices page: last frame thumbnail', () => {
  it('shows the frame the device last received', async () => {
    const api = await harness();

    await api.device().getFrame();
    const sent = await api.lastFrame(api.devToken);

    expect(sent).not.toBeNull();
    const device = await summary(api, DEV_DEVICE_ID);
    expect(device.thumbnail).not.toBeNull();
    expect(device.thumbnail).toEqual(sent!.png);
  });

  it('follows the last frame sent, not an earlier one', async () => {
    const api = await harness();

    await api.device().getFrame();
    const first = (await summary(api, DEV_DEVICE_ID)).thumbnail;

    // A layout switch changes the frame inputs; the device polls it.
    api.frameInputs.set({ layout: gradientLayout });
    api.clock.advance(60_000);
    await api.device().getFrame();

    const second = (await summary(api, DEV_DEVICE_ID)).thumbnail;
    expect(second).not.toBeNull();
    expect(second).not.toEqual(first);
    expect(second).toEqual((await api.lastFrame(api.devToken))!.png);
  });

  it('keeps each device to its own last frame', async () => {
    const api = await harness();
    await api.seedDevice({ token: 'unit-two', id: 'unit-two' });

    const one = await api.device().getFrame();
    api.frameInputs.set({ layout: gradientLayout });
    const two = await api.device({ token: 'unit-two' }).getFrame();
    expect(one.etag).not.toBe(two.etag);

    expect((await summary(api, DEV_DEVICE_ID)).thumbnail).toEqual(
      (await api.lastFrame(api.devToken))!.png,
    );
    expect((await summary(api, 'unit-two')).thumbnail).toEqual(
      (await api.lastFrame('unit-two'))!.png,
    );
  });

  it('has no thumbnail until the device has polled', async () => {
    const api = await harness();

    expect((await summary(api, DEV_DEVICE_ID)).thumbnail).toBeNull();
  });
});

describe('Devices page: force full refresh', () => {
  it('answers the next poll with a full gray2 frame even when nothing changed', async () => {
    const api = await harness();

    const first = await api.device().getFrame();
    expect(first.status).toBe(200);
    expect(first.refresh).toBe('full');
    expect(first.format).toBe('gray2');

    // Nothing has changed, so a poll with the current ETag is a 304...
    expect(
      (await api.device().getFrame({ ifNoneMatch: first.etag! })).status,
    ).toBe(304);

    // ...until the owner forces a full refresh.
    expect(await api.dashboard.forceFull(DEV_DEVICE_ID)).toBe(true);

    const forced = await api.device().getFrame({ ifNoneMatch: first.etag! });
    expect(forced.status).toBe(200);
    expect(forced.refresh).toBe('full');
    expect(forced.format).toBe('gray2');
    expect(forced.body).toHaveLength(96_000);

    // One-shot: that poll consumed the request.
    expect(
      (await api.device().getFrame({ ifNoneMatch: forced.etag! })).status,
    ).toBe(304);
  });

  it('does not force a device that is not there', async () => {
    const api = await harness();

    expect(await api.dashboard.forceFull('no-such-device')).toBe(false);
  });
});

describe('Devices page: remove', () => {
  it('removes a device, and its next request is a 401', async () => {
    const api = await harness();
    await api.device().getFrame();

    expect(await api.dashboard.remove(DEV_DEVICE_ID)).toBe(true);

    expect(
      (await api.dashboard.listDevices()).some(
        (device) => device.id === DEV_DEVICE_ID,
      ),
    ).toBe(false);
    expect((await api.device().getFrame()).status).toBe(401);
    expect(await api.device().reportStatus(STATUS)).toBe(401);
  });

  it('reports a device that is already gone as not removed', async () => {
    const api = await harness();

    expect(await api.dashboard.remove(DEV_DEVICE_ID)).toBe(true);
    expect(await api.dashboard.remove(DEV_DEVICE_ID)).toBe(false);
  });
});
