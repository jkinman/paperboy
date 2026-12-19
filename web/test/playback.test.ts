import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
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

function helloWidgets(x: number, w: number): StoredWidgetInstance[] {
  return [{ id: 'hello', type: 'hello', box: { x, y: 0, w, h: PANEL_HEIGHT } }];
}

async function twoLayouts(api: ApiHarness) {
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
  return { full, half };
}

async function deviceWithTwoLayouts(api: ApiHarness) {
  const layouts = await twoLayouts(api);
  await api.dashboard.addLayout('dev', layouts.full.id);
  await api.dashboard.addLayout('dev', layouts.half.id);
  return layouts;
}

describe('a new device and its own layouts', () => {
  it('starts empty and shows the built-in Hello screen', async () => {
    const api = await harness();

    const devices = await api.dashboard.listDevices();
    const device = devices.find((candidate) => candidate.id === 'dev')!;
    expect(device.layouts).toEqual([]);

    const shown = await api.device().getFrame();
    expect(shown.status).toBe(200);
    expect(shown.refresh).toBe('full');
    expect(shown.format).toBe('gray2');
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe('hello');
  });

  it('shows the first of its own layouts, pinned, once a layout is added', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);

    expect(await api.dashboard.addLayout('dev', full.id)).toBe(true);
    expect(await api.dashboard.addLayout('dev', half.id)).toBe(true);
    const device = (await api.dashboard.listDevices()).find(
      (candidate) => candidate.id === 'dev',
    )!;
    expect(device.layouts.map((entry) => entry.layoutId)).toEqual([
      full.id,
      half.id,
    ]);
    expect(device.layouts.map((entry) => entry.position)).toEqual([0, 1]);
    expect(device.layouts[0]?.dwellSeconds).toBe(300);
    expect(device.layouts[0]?.dwellOverride).toBeNull();

    const shown = await api.device().getFrame();
    expect(shown.status).toBe(200);
    expect(shown.format).toBe('gray2');
    expect(shown.refresh).toBe('full');
    expect(shown.gray2).toHaveLength(PANEL_WIDTH * PANEL_HEIGHT);
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe(full.id);

    api.clock.advance(30 * 60 * 1000);
    const later = await api.device().getFrame({ ifNoneMatch: shown.etag! });
    expect(later.status).toBe(304);
    expect(later.etag).toBe(shown.etag);
  });

  it('appends a newly added layout without changing the current one', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);
    await api.dashboard.addLayout('dev', full.id);
    const first = await api.device().getFrame();

    await api.dashboard.addLayout('dev', half.id);
    const still = await api.device().getFrame({ ifNoneMatch: first.etag! });

    expect(still.status).toBe(304);
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe(full.id);
  });
});

describe('cycling', () => {
  it('moves to the next layout after the 5-minute dwell and wraps at the end', async () => {
    const api = await harness();
    await deviceWithTwoLayouts(api);
    await api.dashboard.setMode('dev', 'cycling');

    const onFirst = await api.device().getFrame();
    expect(onFirst.status).toBe(200);

    api.clock.advance(5 * 60 * 1000 - 1000);
    const stillFirst = await api.device().getFrame({
      ifNoneMatch: onFirst.etag!,
    });
    expect(stillFirst.status).toBe(304);
    expect(stillFirst.etag).toBe(onFirst.etag);

    api.clock.advance(2000);
    const onSecond = await api.device().getFrame({ ifNoneMatch: onFirst.etag! });
    expect(onSecond.status).toBe(200);
    expect(onSecond.refresh).toBe('full');
    expect(onSecond.format).toBe('gray2');
    expect(onSecond.gray2).not.toEqual(onFirst.gray2);

    api.clock.advance(5 * 60 * 1000);
    const wrapped = await api.device().getFrame({ ifNoneMatch: onSecond.etag! });
    expect(wrapped.status).toBe(200);
    expect(wrapped.etag).toBe(onFirst.etag);
    expect(wrapped.gray2).toEqual(onFirst.gray2);
  });

  it('respects a per-layout dwell override on the device layout list', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);
    await api.dashboard.addLayout('dev', full.id, 30);
    await api.dashboard.addLayout('dev', half.id, 600);
    await api.dashboard.setMode('dev', 'cycling');

    const onFirst = await api.device().getFrame();

    api.clock.advance(31_000);
    const onSecond = await api.device().getFrame({
      ifNoneMatch: onFirst.etag!,
    });
    expect(onSecond.status).toBe(200);
    expect(onSecond.gray2).not.toEqual(onFirst.gray2);

    api.clock.advance(600_000 - 2000);
    const stillSecond = await api.device().getFrame({
      ifNoneMatch: onSecond.etag!,
    });
    expect(stillSecond.status).toBe(304);

    api.clock.advance(2000);
    const wrapped = await api.device().getFrame({ ifNoneMatch: onSecond.etag! });
    expect(wrapped.etag).toBe(onFirst.etag);
  });

  it('freezes the layout it is showing when pinned', async () => {
    const api = await harness();
    await deviceWithTwoLayouts(api);
    await api.dashboard.setMode('dev', 'cycling');

    const onFirst = await api.device().getFrame();
    api.clock.advance(5 * 60 * 1000 + 1000);
    const onSecond = await api.device().getFrame();
    expect(onSecond.status).toBe(200);

    await api.dashboard.setMode('dev', 'pinned');
    api.clock.advance(60 * 60 * 1000);
    const frozen = await api.device().getFrame({ ifNoneMatch: onSecond.etag! });

    expect(frozen.gray2).not.toEqual(onFirst.gray2);
    expect((await api.deviceRecord(api.devToken))!.activeLayoutId).toBe('half');

    const settled = await api.device().getFrame({ ifNoneMatch: frozen.etag! });
    expect(settled.status).toBe(304);
    expect(settled.etag).toBe(frozen.etag);
  });
});

describe('Show now', () => {
  it('makes the chosen layout current and restarts its dwell, keeping the mode', async () => {
    const api = await harness();
    const { half } = await deviceWithTwoLayouts(api);
    await api.dashboard.setMode('dev', 'cycling');

    const onFirst = await api.device().getFrame();

    api.clock.advance(4 * 60 * 1000);
    expect(await api.dashboard.setLayout('dev', half.id)).toBe(true);
    expect((await api.deviceRecord(api.devToken))?.mode).toBe('cycling');
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe('half');

    const onSecond = await api.device().getFrame({ ifNoneMatch: onFirst.etag! });
    expect(onSecond.status).toBe(200);
    expect(onSecond.refresh).toBe('full');

    api.clock.advance(5 * 60 * 1000 - 1000);
    const stillSecond = await api.device().getFrame({
      ifNoneMatch: onSecond.etag!,
    });
    expect(stillSecond.status).toBe(304);

    api.clock.advance(2000);
    const advanced = await api.device().getFrame({
      ifNoneMatch: onSecond.etag!,
    });
    expect(advanced.status).toBe(200);
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe('full');
  });

  it('keeps a pinned device pinned', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);
    await api.dashboard.addLayout('dev', full.id);
    await api.dashboard.addLayout('dev', half.id);

    await api.dashboard.setLayout('dev', half.id);

    expect((await api.deviceRecord(api.devToken))?.mode).toBe('pinned');
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe('half');
    await api.device().getFrame();
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe('half');
  });

  it('does not show a layout that is not on the device', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);
    await api.dashboard.addLayout('dev', full.id);

    expect(await api.dashboard.setLayout('dev', half.id)).toBe(false);
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe('full');
  });
});
