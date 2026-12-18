/**
 * Layouts, rotations and cycling (ticket #16, web/SPEC.md → Modules → Device
 * state machine, → Layout, → Rotation; protocol/SPEC.md → Rotation, cycling and
 * pinned).
 *
 * The seam is the device's poll. The owner's Rotations-screen actions create,
 * order and edit layouts and rotations; the test then acts as the device —
 * polling frames over fake time — and asserts the layout it is shown, the
 * refresh kind and the wrapping. Nothing reaches into the database directly.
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

describe('a new device and its rotation', () => {
  it('shows the first layout of the default rotation, pinned', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);
    await api.dashboard.rotations.create('Work', [full.id, half.id]);

    const shown = await api.device().getFrame();

    expect(shown.status).toBe(200);
    expect(shown.format).toBe('gray2');
    expect(shown.refresh).toBe('full');
    expect(shown.gray2).toHaveLength(PANEL_WIDTH * PANEL_HEIGHT);

    // Pinned: it stays on that layout long past the dwell, and the server
    // answers the unchanged poll with a 304.
    api.clock.advance(30 * 60 * 1000);
    const later = await api.device().getFrame({ ifNoneMatch: shown.etag! });

    expect(later.status).toBe(304);
    expect(later.etag).toBe(shown.etag);
  });
});

describe('cycling', () => {
  it('moves to the next layout after the 5-minute dwell and wraps at the end', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);
    await api.dashboard.rotations.create('Work', [full.id, half.id]);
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

  it('respects a per-layout dwell override', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api);
    const rotation = await api.dashboard.rotations.create('Work', [
      full.id,
      half.id,
    ]);
    // The first layout is brief, the second long.
    await api.dashboard.rotations.setDwell(rotation.id, full.id, 30);
    await api.dashboard.rotations.setDwell(rotation.id, half.id, 600);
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
    const { full, half } = await twoLayouts(api);
    await api.dashboard.rotations.create('Work', [full.id, half.id]);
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

describe('the Rotations screen', () => {
  it('creates, reorders and edits a rotation, and a device follows it', async () => {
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

    // A pinned device is on the first layout...
    const first = await api.device().getFrame();
    expect(first.status).toBe(200);

    // ...and follows the rotation when it is reordered.
    await api.dashboard.rotations.reorder(created.id, [half.id, full.id]);
    const reordered = await api.dashboard.rotations.list();
    expect(reordered[0].layouts.map((entry) => entry.layoutId)).toEqual([
      half.id,
      full.id,
    ]);

    const afterReorder = await api.device().getFrame({
      ifNoneMatch: first.etag!,
    });
    expect(afterReorder.status).toBe(200);
    expect(afterReorder.gray2).not.toEqual(first.gray2);

    // Editing a dwell override is reflected on the screen and in the timing.
    await api.dashboard.rotations.setDwell(created.id, half.id, 120);
    const edited = await api.dashboard.rotations.list();
    const halfEntry = edited[0].layouts.find(
      (entry) => entry.layoutId === half.id,
    );
    expect(halfEntry?.dwellOverride).toBe(120);
    expect(halfEntry?.dwellSeconds).toBe(120);
  });
});
