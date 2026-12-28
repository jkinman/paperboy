import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { storedWidgetData } from '../src/frame/inputs';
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
  toRenderLayout,
} from '../src/layouts';
import type { StoredWidgetInstance } from '../src/layouts/types';
import { WIDGETS, render, type WidgetBox } from '../src/rendering';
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

function widget(
  id: string,
  box: WidgetBox,
  extra: Partial<StoredWidgetInstance> = {},
): StoredWidgetInstance {
  return { id, type: 'hello', box, ...extra };
}

async function deviceOn(
  api: ApiHarness,
  widgets: readonly StoredWidgetInstance[],
): Promise<string> {
  const layout = await api.seedLayout({ id: 'full', name: 'Full', widgets });
  await api.dashboard.addLayout('dev', layout.id);
  return layout.id;
}

const FULL = { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT };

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

describe('the Layout editor screen', () => {
  it('lists the layouts with their widget counts and creates a new one to edit', async () => {
    const api = await harness();
    const seeded = await api.seedLayout({
      id: 'home',
      name: 'Home',
      widgets: [widget('a', cellsToBox({ col: 0, row: 0, cols: 1, rows: 1 }))],
    });

    const before = await api.dashboard.layouts.list();
    expect(before.map((layout) => layout.id)).toEqual([seeded.id]);
    expect(before[0].name).toBe('Home');
    expect(before[0].widgetCount).toBe(1);
    expect(before[0].updatedAt).toBeInstanceOf(Date);

    const created = await api.dashboard.layouts.create('Desk');
    expect(created.name).toBe('Desk');
    expect(created.widgets).toEqual([]);

    const listed = await api.dashboard.layouts.list();
    expect(listed.map((layout) => layout.name)).toEqual(['Home', 'Desk']);

    expect((await api.dashboard.layouts.get(created.id))?.id).toBe(created.id);
    expect(await api.dashboard.layouts.get('missing')).toBeNull();

    await api.dashboard.layouts.rename(created.id, 'Desk v2');
    expect((await api.dashboard.layouts.get(created.id))?.name).toBe('Desk v2');
    expect(await api.dashboard.layouts.rename('missing', 'Nope')).toBe(false);
  });

  it('offers every registered widget type to add, with a label and a default size', async () => {
    const api = await harness();

    const options = api.dashboard.layouts.options();

    expect(options.map((option) => option.type).sort()).toEqual(
      Object.keys(WIDGETS).sort(),
    );
    for (const option of options) {
      expect(option.label).not.toBe('');
      expect(option.defaultCols).toBeGreaterThanOrEqual(1);
      expect(option.defaultRows).toBeGreaterThanOrEqual(1);
      expect(option.defaultCols).toBeLessThanOrEqual(4);
      expect(option.defaultRows).toBeLessThanOrEqual(3);
      expect(Array.isArray(option.settingsFields)).toBe(true);
      expect(option.settingsHelp).not.toBe('');
    }

    expect(options.some((option) => option.type === 'weather-precipitation')).toBe(
      false,
    );
    const weather = options.find((option) => option.type === 'weather');
    expect(weather).toEqual(
      expect.objectContaining({
        label: 'Weather',
        defaultCols: 4,
        defaultRows: 3,
      }),
    );
    expect(weather?.settingsFields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'checkbox',
          name: 'showIcon',
          defaultValue: true,
        }),
        expect.objectContaining({
          kind: 'checkbox',
          name: 'showTemperature',
          defaultValue: true,
        }),
        expect.objectContaining({
          kind: 'checkbox',
          name: 'showPrecipitation',
          defaultValue: true,
        }),
        expect.objectContaining({
          kind: 'select',
          name: 'precipitationStyle',
          defaultValue: 'curve',
          choices: [
            { value: 'curve', label: 'Curve' },
            { value: 'bars', label: 'Bars' },
            { value: 'line', label: 'Line' },
          ],
        }),
      ]),
    );

    const gauge = options.find((option) => option.type === 'gauge');
    expect(gauge?.settingsFields).toEqual([
      expect.objectContaining({
        kind: 'select',
        name: 'provider',
        choices: expect.arrayContaining([
          expect.objectContaining({ value: 'openrouter' }),
          expect.objectContaining({ value: 'anthropic' }),
        ]),
      }),
    ]);
  });

  it('presents the todo widget as a Document summary with a link field', async () => {
    const api = await harness();

    const options = api.dashboard.layouts.options();
    const todo = options.find((option) => option.type === 'todo');

    expect(todo?.label).toBe('Document summary');
    expect(todo?.settingsFields).toEqual([
      expect.objectContaining({
        kind: 'text',
        name: 'url',
        label: 'Google Doc or Sheet link',
      }),
    ]);
  });

  it('re-renders the device on a settings-only edit', async () => {
    const api = await harness();
    const layout = await api.seedLayout({
      id: 'full',
      name: 'Full',
      widgets: [
        widget('gauge', FULL, {
          type: 'gauge',
          settings: { provider: 'openrouter' },
        }),
      ],
    });
    await api.dashboard.addLayout('dev', layout.id);

    const before = await api.device().getFrame();

    const saved = await api.dashboard.layouts.save(layout.id, [
      widget('gauge', FULL, { type: 'gauge', settings: { provider: 'anthropic' } }),
    ]);
    expect(saved.ok).toBe(true);

    const after = await api.device().getFrame({ ifNoneMatch: before.etag! });
    expect(after.status).toBe(200);
    expect(after.etag).not.toBe(before.etag);
  });

  it('saves Weather display choices and re-renders when they change', async () => {
    const api = await harness();
    const layout = await api.seedLayout({
      id: 'weather-layout',
      name: 'Weather',
      widgets: [
        widget('weather', FULL, {
          type: 'weather',
          settings: { showIcon: false },
        }),
      ],
    });
    await api.dashboard.addLayout('dev', layout.id);
    const before = await api.device().getFrame();

    const settings = {
      showIcon: false,
      showPrecipitation: true,
      precipitationStyle: 'line',
    };
    const saved = await api.dashboard.layouts.save(layout.id, [
      widget('weather', FULL, { type: 'weather', settings }),
    ]);
    expect(saved.ok).toBe(true);
    if (saved.ok) {
      expect(saved.layout.widgets[0].settings).toEqual(settings);
    }

    const after = await api.device().getFrame({ ifNoneMatch: before.etag! });
    expect(after.status).toBe(200);
    expect(after.etag).not.toBe(before.etag);
  });

  it('refuses invalid per-widget settings before writing anything', async () => {
    const api = await harness();
    const layout = await api.seedLayout({
      id: 'full',
      name: 'Full',
      widgets: [
        widget('gauge', FULL, {
          type: 'gauge',
          settings: { provider: 'openrouter' },
        }),
      ],
    });
    await api.dashboard.addLayout('dev', layout.id);
    const before = await api.device().getFrame();

    const rejected = await api.dashboard.layouts.save(layout.id, [
      widget('gauge', FULL, { type: 'gauge', settings: { provider: 'clog' } }),
    ]);
    expect(rejected).toEqual(
      expect.objectContaining({
        ok: false,
        reason: 'invalidSettings',
        id: 'gauge',
        field: 'provider',
      }),
    );

    const after = await api.device().getFrame({ ifNoneMatch: before.etag! });
    expect(after.status).toBe(304);
  });
});

describe('saving a layout updates devices on their next poll', () => {
  it('re-renders the device showing an edited layout', async () => {
    const api = await harness();
    const layoutId = await deviceOn(api, [widget('hello', FULL)]);

    const before = await api.device().getFrame();
    expect(before.status).toBe(200);
    expect(before.refresh).toBe('full');

    const saved = await api.dashboard.layouts.save(layoutId, [
      widget('hello', {
        x: PANEL_WIDTH / 2,
        y: 0,
        w: PANEL_WIDTH / 2,
        h: PANEL_HEIGHT,
      }),
    ]);
    expect(saved.ok).toBe(true);

    const after = await api.device().getFrame({ ifNoneMatch: before.etag! });
    expect(after.status).toBe(200);
    expect(after.etag).not.toBe(before.etag);
    expect(after.gray2).not.toEqual(before.gray2);
  });

  it('refuses overlapping widgets, leaving the device frame unchanged', async () => {
    const api = await harness();
    const layoutId = await deviceOn(api, [widget('hello', FULL)]);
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

    const data = await storedWidgetData(api.deps.db, api.clock.now());
    const direct = await render(toRenderLayout({ id: 'preview', widgets }), data);
    expect(preview.png).toEqual(direct.png);
    expect(preview.gray2).toEqual(direct.gray2);
    expect(preview.bw1).toEqual(direct.bw1);
    expect(Array.from(preview.png.subarray(0, 8))).toEqual([
      137, 80, 78, 71, 13, 10, 26, 10,
    ]);

    const png = await api.dashboard.layouts.previewPng(widgets);
    expect(Buffer.from(png, 'base64')).toEqual(Buffer.from(direct.png));
    expect(png.startsWith('data:image/png;base64,')).toBe(false);
  });
});
