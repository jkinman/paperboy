/**
 * Device-owned layouts and cycling (#114, web/SPEC.md → Modules → Device state
 * machine, → Layout; protocol/SPEC.md → Rotation, cycling and pinned).
 *
 * The seam is the device's poll. The owner adds layouts to its device, then the
 * test acts as the device — polling frames over fake time — and asserts the
 * layout it is shown, the refresh kind and the wrapping. Nothing reaches into
 * the database directly.
 */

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

/**
 * A stored layout of the hello widget in a box: two layouts with different boxes
 * render visibly differently, so a layout switch is observable in the frame
 * body, not just its ETag.
 */
function helloWidgets(x: number, w: number): StoredWidgetInstance[] {
  return [{ id: 'hello', type: 'hello', box: { x, y: 0, w, h: PANEL_HEIGHT } }];
}

/** A full-width first layout and a right-half second one. */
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

/** Adds the two layouts to the seeded device, in order. */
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
    // The built-in Hello layout, not a stored one.
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe('hello');
  });

  it('shows the first of its own layouts, pinned, once a layout is added', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);

    // The first added layout becomes current and has the five-minute default.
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

    // Pinned: it stays on that layout long past the dwell, and the server
    // answers the unchanged poll with a 304.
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

    // One second short of the dwell: still the first layout.
    api.clock.advance(5 * 60 * 1000 - 1000);
    const stillFirst = await api.device().getFrame({
      ifNoneMatch: onFirst.etag!,
    });
    expect(stillFirst.status).toBe(304);
    expect(stillFirst.etag).toBe(onFirst.etag);

    // The dwell has elapsed: the next layout, as a full gray2 refresh.
    api.clock.advance(2000);
    const onSecond = await api.device().getFrame({ ifNoneMatch: onFirst.etag! });
    expect(onSecond.status).toBe(200);
    expect(onSecond.refresh).toBe('full');
    expect(onSecond.format).toBe('gray2');
    expect(onSecond.gray2).not.toEqual(onFirst.gray2);

    // Another dwell later it wraps back to the first layout.
    api.clock.advance(5 * 60 * 1000);
    const wrapped = await api.device().getFrame({ ifNoneMatch: onSecond.etag! });
    expect(wrapped.status).toBe(200);
    expect(wrapped.etag).toBe(onFirst.etag);
    expect(wrapped.gray2).toEqual(onFirst.gray2);
  });

  it('respects a per-layout dwell override on the device layout list', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);
    // The first layout is brief, the second long.
    await api.dashboard.addLayout('dev', full.id, 30);
    await api.dashboard.addLayout('dev', half.id, 600);
    await api.dashboard.setMode('dev', 'cycling');

    const onFirst = await api.device().getFrame();

    // 30 s override: the second layout arrives sooner than the 5-minute default.
    api.clock.advance(31_000);
    const onSecond = await api.device().getFrame({
      ifNoneMatch: onFirst.etag!,
    });
    expect(onSecond.status).toBe(200);
    expect(onSecond.gray2).not.toEqual(onFirst.gray2);

    // 600 s override: the second layout is still up just short of it...
    api.clock.advance(600_000 - 2000);
    const stillSecond = await api.device().getFrame({
      ifNoneMatch: onSecond.etag!,
    });
    expect(stillSecond.status).toBe(304);

    // ...and wraps to the first once it elapses.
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

    // Pinning keeps the layout that was on screen...
    await api.dashboard.setMode('dev', 'pinned');
    api.clock.advance(60 * 60 * 1000);
    const frozen = await api.device().getFrame({ ifNoneMatch: onSecond.etag! });

    // ...so an hour later it is still the second layout, not the first (the
    // frame changes only its badge, pinned instead of cycling)...
    expect(frozen.gray2).not.toEqual(onFirst.gray2);
    expect((await api.deviceRecord(api.devToken))!.activeLayoutId).toBe('half');

    // ...and a further poll confirms it is frozen: nothing changes at all.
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

    // Move to the second layout four minutes in: its dwell restarts now.
    api.clock.advance(4 * 60 * 1000);
    expect(await api.dashboard.setLayout('dev', half.id)).toBe(true);
    expect((await api.deviceRecord(api.devToken))?.mode).toBe('cycling');
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe('half');

    const onSecond = await api.device().getFrame({ ifNoneMatch: onFirst.etag! });
    expect(onSecond.status).toBe(200);
    expect(onSecond.refresh).toBe('full');

    // A second short of five minutes from Show now: still the chosen layout.
    api.clock.advance(5 * 60 * 1000 - 1000);
    const stillSecond = await api.device().getFrame({
      ifNoneMatch: onSecond.etag!,
    });
    expect(stillSecond.status).toBe(304);

    // Once that full dwell elapses it advances to the next layout in order.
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

describe('the Rotations screen', () => {
  it('creates, reorders and edits a rotation', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);

    const listLayouts = await api.dashboard.rotations.listLayouts();
    expect(listLayouts.map((layout) => layout.id).sort()).toEqual([
      full.id,
      half.id,
    ]);

    // Create a rotation from two layouts, in order.
    const created = await api.dashboard.rotations.create('Work', [
      full.id,
      half.id,
    ]);
    expect(created.name).toBe('Work');

    const rotations = await api.dashboard.rotations.list();
    expect(rotations).toHaveLength(1);
    expect(rotations[0].layouts.map((entry) => entry.layoutId)).toEqual([
      full.id,
      half.id,
    ]);
    // The default dwell: five minutes, with no override.
    expect(rotations[0].layouts[0].dwellSeconds).toBe(300);
    expect(rotations[0].layouts[0].dwellOverride).toBeNull();

    await api.dashboard.rotations.reorder(created.id, [half.id, full.id]);
    const reordered = await api.dashboard.rotations.list();
    expect(reordered[0].layouts.map((entry) => entry.layoutId)).toEqual([
      half.id,
      full.id,
    ]);

    // Editing a dwell override is reflected on the screen.
    await api.dashboard.rotations.setDwell(created.id, half.id, 120);
    const edited = await api.dashboard.rotations.list();
    const halfEntry = edited[0].layouts.find(
      (entry) => entry.layoutId === half.id,
    );
    expect(halfEntry?.dwellOverride).toBe(120);
    expect(halfEntry?.dwellSeconds).toBe(120);
  });
});
