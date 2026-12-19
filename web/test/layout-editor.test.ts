/**
 * The layout editor (ticket #18, web/SPEC.md → Dashboard screens → Layout
 * editor, → Layout, web/SPEC.md → Testing Decisions).
 *
 * The seam is the editor module plus the device's poll. The grid and placement
 * functions are pure, so the editor can snap a drag and refuse an overlap before
 * anything is saved; the test then saves a layout the way the editor's form
 * does and acts as the device — polling a frame — to see the change land on the
 * next poll. The preview is checked against the real frame renderer's own output
 * for the same draft, so a browser approximation could not pass.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import {
  GRID_CELL_HEIGHT,
  GRID_CELL_WIDTH,
  GRID_COLUMNS,
  GRID_ROWS,
  cellsToBox,
  findFreeSpot,
  moveWidget,
  overlaps,
  placeWidget,
  removeWidget,
  resizeWidget,
  setWidgetSettings,
  snapBox,
} from '../src/dashboard/layouts';
import { storedWidgetData } from '../src/frame/inputs';
import { toRenderLayout } from '../src/layouts';
import type { StoredWidgetInstance } from '../src/layouts/types';
import { render, type WidgetBox } from '../src/rendering';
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

/** A stored widget instance of the registered `hello` widget, in `box`. */
function widget(
  id: string,
  box: WidgetBox,
  extra: Partial<StoredWidgetInstance> = {},
): StoredWidgetInstance {
  return { id, type: 'hello', box, ...extra };
}

/**
 * Seeds a layout and puts the seeded device on it the way the owner does: by
 * adding it to the device's own layout list. A device with no layouts falls
 * back to the hello layout, so the device layout is what makes an edit to this
 * layout observable.
 */
async function deviceOn(
  api: ApiHarness,
  widgets: readonly StoredWidgetInstance[],
): Promise<string> {
  const layout = await api.seedLayout({ id: 'full', name: 'Full', widgets });
  await api.dashboard.addLayout('dev', layout.id);
  return layout.id;
}

describe('the layout grid', () => {
  it('is 4 x 3 cells of 200 x 160 that fill the 800 x 480 panel', () => {
    expect(GRID_COLUMNS).toBe(4);
    expect(GRID_ROWS).toBe(3);
    expect(GRID_CELL_WIDTH).toBe(200);
    expect(GRID_CELL_HEIGHT).toBe(160);
    expect(GRID_COLUMNS * GRID_CELL_WIDTH).toBe(PANEL_WIDTH);
    expect(GRID_ROWS * GRID_CELL_HEIGHT).toBe(PANEL_HEIGHT);
  });

  it('snaps a pixel box to the nearest whole cells', () => {
    expect(snapBox({ x: 190, y: 170, w: 210, h: 170 })).toEqual({
      x: 200,
      y: 160,
      w: 200,
      h: 160,
    });
    expect(snapBox({ x: 280, y: 60, w: 350, h: 300 })).toEqual({
      x: 200,
      y: 0,
      w: 400,
      h: 320,
    });
  });

  it('keeps a snapped box on the panel and at least one cell big', () => {
    // Nudged off the top-left, and one that would run off the right edge.
    expect(snapBox({ x: -40, y: -30, w: 200, h: 160 })).toEqual({
      x: 0,
      y: 0,
      w: 200,
      h: 160,
    });
    expect(snapBox({ x: 600, y: 0, w: 400, h: 160 })).toEqual({
      x: 600,
      y: 0,
      w: 200,
      h: 160,
    });
    // A zero-size drag still lands on a whole cell.
    expect(snapBox({ x: 0, y: 0, w: 0, h: 0 })).toEqual({
      x: 0,
      y: 0,
      w: 200,
      h: 160,
    });
  });

  it('treats touching edges as no overlap', () => {
    const left = { x: 0, y: 0, w: 200, h: 160 };
    const right = { x: 200, y: 0, w: 200, h: 160 };
    expect(overlaps(left, right)).toBe(false);
    expect(overlaps(left, { x: 100, y: 0, w: 200, h: 160 })).toBe(true);
  });
});

describe('placing widgets on the grid', () => {
  it('adds a widget snapped to its cell', () => {
    const result = placeWidget(
      [],
      widget('a', { x: 190, y: 170, w: 190, h: 150 }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.box).toEqual({ x: 200, y: 160, w: 200, h: 160 });
    expect(result.widgets).toEqual([
      { id: 'a', type: 'hello', box: { x: 200, y: 160, w: 200, h: 160 } },
    ]);
  });

  it('refuses a placement that overlaps another widget', () => {
    const existing = [widget('a', cellsToBox({ col: 0, row: 0, cols: 1, rows: 1 }))];

    const result = placeWidget(
      existing,
      widget('b', cellsToBox({ col: 0, row: 0, cols: 1, rows: 1 })),
    );

    expect(result).toEqual({
      ok: false,
      reason: 'overlap',
      id: 'b',
      conflicts: ['a'],
    });
  });

  it('moves a widget to a free cell, keeping its type and settings', () => {
    const widgets = [
      widget('a', cellsToBox({ col: 0, row: 0, cols: 1, rows: 1 }), {
        settings: { days: 3 },
      }),
      widget('b', cellsToBox({ col: 1, row: 0, cols: 1, rows: 1 })),
    ];

    const result = moveWidget(
      widgets,
      'a',
      cellsToBox({ col: 3, row: 2, cols: 1, rows: 1 }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const moved = result.widgets.find((candidate) => candidate.id === 'a')!;
    expect(moved.box).toEqual({ x: 600, y: 320, w: 200, h: 160 });
    expect(moved.settings).toEqual({ days: 3 });
    expect(moved.type).toBe('hello');
  });

  it('refuses to move a widget onto another one', () => {
    const widgets = [
      widget('a', cellsToBox({ col: 0, row: 0, cols: 1, rows: 1 })),
      widget('b', cellsToBox({ col: 1, row: 0, cols: 1, rows: 1 })),
    ];

    expect(
      moveWidget(widgets, 'a', cellsToBox({ col: 1, row: 0, cols: 1, rows: 1 })),
    ).toEqual({ ok: false, reason: 'overlap', id: 'a', conflicts: ['b'] });
  });

  it('resizes a widget to whole cells and refuses a size that overlaps', () => {
    const widgets = [widget('a', cellsToBox({ col: 0, row: 0, cols: 1, rows: 1 }))];
    const grown = resizeWidget(widgets, 'a', { x: 0, y: 0, w: 430, h: 330 });
    expect(grown.ok).toBe(true);
    if (!grown.ok) return;
    expect(grown.box).toEqual({ x: 0, y: 0, w: 400, h: 320 });

    const withNeighbour = [
      widget('a', cellsToBox({ col: 0, row: 0, cols: 2, rows: 2 })),
      widget('b', cellsToBox({ col: 2, row: 0, cols: 1, rows: 1 })),
    ];
    expect(
      resizeWidget(withNeighbour, 'a', { x: 0, y: 0, w: 800, h: 320 }),
    ).toEqual({ ok: false, reason: 'overlap', id: 'a', conflicts: ['b'] });
  });

  it('edits settings and removes widgets without touching the grid', () => {
    const widgets = [widget('a', cellsToBox({ col: 2, row: 1, cols: 1, rows: 1 }))];

    const edited = setWidgetSettings(widgets, 'a', { days: 5 });

    expect(edited[0].settings).toEqual({ days: 5 });
    expect(edited[0].box).toEqual(widgets[0].box);
    expect(removeWidget(edited, 'a')).toEqual([]);
  });

  it('finds the first free cell for a new widget, or none when the panel is full', () => {
    const first = [widget('a', cellsToBox({ col: 0, row: 0, cols: 1, rows: 1 }))];
    expect(findFreeSpot(first, 1, 1)).toEqual({ col: 1, row: 0, cols: 1, rows: 1 });

    const full: StoredWidgetInstance[] = [];
    for (let row = 0; row < GRID_ROWS; row += 1) {
      for (let col = 0; col < GRID_COLUMNS; col += 1) {
        full.push(widget(`w-${col}-${row}`, cellsToBox({ col, row, cols: 1, rows: 1 })));
      }
    }
    expect(findFreeSpot(full, 1, 1)).toBeNull();
    expect(findFreeSpot(full, 2, 1)).toBeNull();
  });
});

describe('saving a layout updates devices on their next poll', () => {
  it('re-renders the device showing an edited layout', async () => {
    const api = await harness();
    const layoutId = await deviceOn(api, [
      widget('hello', { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT }),
    ]);

    const before = await api.device().getFrame();
    expect(before.status).toBe(200);
    expect(before.refresh).toBe('full');

    // The editor saves the same widget, resized to the right half of the panel.
    const saved = await api.dashboard.layouts.save(layoutId, [
      widget('hello', { x: PANEL_WIDTH / 2, y: 0, w: PANEL_WIDTH / 2, h: PANEL_HEIGHT }),
    ]);
    expect(saved.ok).toBe(true);

    const after = await api.device().getFrame({ ifNoneMatch: before.etag! });
    expect(after.status).toBe(200);
    expect(after.etag).not.toBe(before.etag);
    expect(after.gray2).not.toEqual(before.gray2);
  });

  it('refuses overlapping widgets, leaving the device frame unchanged', async () => {
    const api = await harness();
    const layoutId = await deviceOn(api, [
      widget('hello', { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT }),
    ]);
    const before = await api.device().getFrame();

    const clash = await api.dashboard.layouts.save(layoutId, [
      widget('a', { x: 0, y: 0, w: 400, h: 480 }),
      widget('b', { x: 0, y: 0, w: 400, h: 480 }),
    ]);
    expect(clash).toEqual({
      ok: false,
      reason: 'overlap',
      conflicts: ['a', 'b'],
    });

    // Nothing was written, so the device still has nothing new to draw.
    const after = await api.device().getFrame({ ifNoneMatch: before.etag! });
    expect(after.status).toBe(304);
  });
});

describe('the editor preview is the real server-rendered frame', () => {
  it('returns exactly what the frame renderer draws for the same draft', async () => {
    const api = await harness();
    const widgets = [
      widget('hello', cellsToBox({ col: 0, row: 0, cols: 1, rows: 1 })),
      widget('hello-2', cellsToBox({ col: 2, row: 1, cols: 2, rows: 2 })),
    ];

    const preview = await api.dashboard.layouts.preview(widgets);

    // The renderer, called directly with the same draft and stored widget data,
    // produces the same bytes: the preview is the panel image, not a mock-up.
    const data = await storedWidgetData(api.deps.db, api.clock.now());
    const direct = await render(toRenderLayout({ id: 'preview', widgets }), data);
    expect(preview.png).toEqual(direct.png);
    expect(preview.gray2).toEqual(direct.gray2);
    expect(preview.bw1).toEqual(direct.bw1);

    // And it is a real PNG (magic bytes), not a browser approximation.
    expect(Array.from(preview.png.subarray(0, 8))).toEqual([
      137, 80, 78, 71, 13, 10, 26, 10,
    ]);
  });
});
