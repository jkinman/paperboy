/**
 * The button endpoint and the cycling/pinned badge (ticket #17, protocol/SPEC.md
 * → Buttons, → Rotation, cycling and pinned; web/SPEC.md → Frame renderer).
 * The device's own layouts are seeded through the dashboard actions (#114).
 *
 * The seam is the device's HTTP call: the test acts as a device, presses `next`
 * or `mode` through the real route handler, and asserts on the frame it gets
 * back — the same headers, body and `ETag` as `GET /frame` — and on the state the
 * next poll then shows. The badge goldens (seam 2) are the independent source of
 * truth for what the compositor draws.
 */

import { readFile } from 'node:fs/promises';

import { PANEL_HEIGHT, PANEL_WIDTH, unpackGray2 } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import type { StoredWidgetInstance } from '../src/layouts/types';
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

/** The decoded pixels of a committed golden frame. */
async function goldenPixels(name: string): Promise<Uint8Array> {
  const bytes = await readFile(
    new URL(`./golden-frames/${name}.gray2`, import.meta.url),
  );
  return unpackGray2(new Uint8Array(bytes));
}

/** Two visibly different layouts: a full-width one and a right-half one. */
function helloWidgets(x: number, w: number): StoredWidgetInstance[] {
  return [{ id: 'hello', type: 'hello', box: { x, y: 0, w, h: PANEL_HEIGHT } }];
}

async function twoLayouts(
  api: ApiHarness,
): Promise<{ full: string; half: string }> {
  const full = await api.seedLayout({
    id: 'full',
    name: 'Full',
    widgets: helloWidgets(0, PANEL_WIDTH),
  });
  const half = await api.seedLayout({
    id: 'half',
    name: 'Half',
    widgets: helloWidgets(PANEL_WIDTH / 2, PANEL_WIDTH / 2),
  });
  await api.dashboard.addLayout('dev', full.id);
  await api.dashboard.addLayout('dev', half.id);
  return { full: full.id, half: half.id };
}

describe('POST /api/v1/button', () => {
  it('rejects a request with no bearer token', async () => {
    const api = await harness();

    const response = await api.request('/api/v1/button', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'next' }),
    });

    expect(response.status).toBe(401);
  });

  it('rejects a body that names no server-side key', async () => {
    const api = await harness();

    const response = await api.request('/api/v1/button', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${api.devToken}`,
      },
      body: JSON.stringify({ key: 'reset' }),
    });

    expect(response.status).toBe(400);
  });

  it('serves the next layout as a full frame and wraps at the end', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);

    const onFirst = await api.device().getFrame();
    expect(onFirst.refresh).toBe('full');

    const onSecond = await api.device().pressButton('next');
    expect(onSecond.status).toBe(200);
    expect(onSecond.format).toBe('gray2');
    expect(onSecond.refresh).toBe('full');
    expect(onSecond.gray2).not.toEqual(onFirst.gray2);
    expect((await api.deviceRecord(api.devToken))!.activeLayoutId).toBe(half);

    // At the end of the device's layouts, `next` wraps back to the first.
    const wrapped = await api.device().pressButton('next');
    expect(wrapped.status).toBe(200);
    expect(wrapped.refresh).toBe('full');
    expect(wrapped.etag).toBe(onFirst.etag);
    expect(wrapped.gray2).toEqual(onFirst.gray2);
    expect((await api.deviceRecord(api.devToken))!.activeLayoutId).toBe(full);
  });

  it('restarts the dwell from the press time while cycling', async () => {
    const api = await harness();
    const { half } = await twoLayouts(api);
    await api.dashboard.setMode('dev', 'cycling');

    const onFirst = await api.device().getFrame();

    // Press `next` four minutes into the first layout's five-minute dwell.
    api.clock.advance(4 * 60 * 1000);
    const onSecond = await api.device().pressButton('next');
    expect(onSecond.refresh).toBe('full');
    expect((await api.deviceRecord(api.devToken))!.activeLayoutId).toBe(half);

    // The dwell restarted at the press: a second short of five more minutes the
    // second layout is still up...
    api.clock.advance(5 * 60 * 1000 - 1000);
    const stillSecond = await api.device().getFrame({
      ifNoneMatch: onSecond.etag!,
    });
    expect(stillSecond.status).toBe(304);
    expect(stillSecond.etag).toBe(onSecond.etag);

    // ...and once that full dwell elapses it wraps back to the first layout.
    api.clock.advance(2000);
    const advanced = await api.device().getFrame({
      ifNoneMatch: onSecond.etag!,
    });
    expect(advanced.status).toBe(200);
    expect(advanced.etag).toBe(onFirst.etag);
  });

  it('toggles cycling and pinned, and the badge follows the mode', async () => {
    const api = await harness();

    // A new device is pinned, so its first frame carries the pinned badge.
    const pinned = await api.device().getFrame();
    expect(pinned.refresh).toBe('full');
    expect(pinned.gray2).toEqual(await goldenPixels('badge-pinned'));

    const toggled = await api.device().pressButton('mode');
    expect(toggled.status).toBe(200);
    expect(toggled.refresh).toBe('full');
    expect((await api.deviceRecord(api.devToken))!.mode).toBe('cycling');
    expect(toggled.gray2).toEqual(await goldenPixels('badge-cycling'));

    // Toggling back pins the layout it is showing and restores the pin badge.
    const back = await api.device().pressButton('mode');
    expect((await api.deviceRecord(api.devToken))!.mode).toBe('pinned');
    expect(back.gray2).toEqual(await goldenPixels('badge-pinned'));
  });
});

describe('the per-device badge', () => {
  it('draws no badge for a device with it turned off', async () => {
    const api = await harness();
    await api.dashboard.setBadge('dev', false);

    const frame = await api.device().getFrame();

    expect(frame.refresh).toBe('full');
    expect(frame.gray2).toEqual(await goldenPixels('hello'));
  });

  it('adds the badge back to that device when it is turned on', async () => {
    const api = await harness();
    await api.dashboard.setBadge('dev', false);
    const plain = await api.device().getFrame();
    expect(plain.gray2).toEqual(await goldenPixels('hello'));

    await api.dashboard.setBadge('dev', true);
    api.clock.advance(1000);
    // Force a full frame: a badge-only change is a small window, so the planner
    // would otherwise send a partial.
    const badged = await api.device().getFrame({ full: true });

    expect(badged.gray2).toEqual(await goldenPixels('badge-pinned'));
  });

  it('sends a small partial refresh when only the badge changes', async () => {
    const api = await harness();
    const badged = await api.device().getFrame();

    await api.dashboard.setBadge('dev', false);
    api.clock.advance(1000);
    const plain = await api.device().getFrame({ ifNoneMatch: badged.etag! });

    expect(plain.status).toBe(200);
    expect(plain.format).toBe('bw1');
    expect(plain.refresh).toBe('partial');
    expect(plain.window).toBeDefined();
  });
});
