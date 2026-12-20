/**
 * The Layout editor screen's server module (ticket #18, web/SPEC.md → Dashboard
 * screens → Layout editor, → Layout, web/SPEC.md → Testing Decisions).
 *
 * The seam is the same one the first half of #18 established: the editor module
 * plus the device's poll. The page lists layouts and creates one to edit; the
 * canvas saves through the module's save, which snaps and refuses overlaps; the
 * preview is the real frame renderer's own output. A test that reached into the
 * database, or that accepted a browser approximation of the panel, could not
 * pass these.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { cellsToBox } from '../src/dashboard/layouts';
import { storedWidgetData } from '../src/frame/inputs';
import { toRenderLayout } from '../src/layouts';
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

/** A stored widget instance of the registered `hello` widget, in `box`. */
function widget(
  id: string,
  box: WidgetBox,
  extra: Partial<StoredWidgetInstance> = {},
): StoredWidgetInstance {
  return { id, type: 'hello', box, ...extra };
}

/**
 * Puts the seeded device on a layout the owner edits by adding it to the
 * device's own layout list, so the device resolves it on each poll (a device
 * with no layouts renders the hello layout instead).
 */
async function deviceOn(api: ApiHarness, layoutId: string): Promise<void> {
  await api.dashboard.addLayout('dev', layoutId);
}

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

    // The "New layout" form creates an empty layout the editor then fills.
    const created = await api.dashboard.layouts.create('Desk');
    expect(created.name).toBe('Desk');
    expect(created.widgets).toEqual([]);

    const listed = await api.dashboard.layouts.list();
    expect(listed.map((layout) => layout.name)).toEqual(['Home', 'Desk']);

    expect((await api.dashboard.layouts.get(created.id))?.id).toBe(created.id);
    expect(await api.dashboard.layouts.get('missing')).toBeNull();

    await api.dashboard.layouts.rename(created.id, 'Desk v2');
    expect((await api.dashboard.layouts.get(created.id))?.name).toBe('Desk v2');
    // A rename of a layout that is not there changes nothing, and says so.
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
      // A default placement always fits on the 4x3 grid.
      expect(option.defaultCols).toBeLessThanOrEqual(4);
      expect(option.defaultRows).toBeLessThanOrEqual(3);
      expect(Array.isArray(option.settingsFields)).toBe(true);
      expect(option.settingsHelp).not.toBe('');
    }

    // The Weather widget is the single addable weather widget and exposes
    // checkboxes for each section plus the precipitation chart style.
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

    // Both gauge widgets expose a structured source selector; the others say
    // plainly that they have no per-widget options.
    for (const type of ['gauge', 'gauge-sparkline']) {
      const gauge = options.find((option) => option.type === type);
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
    }
  });

  it('previews a draft with the real frame renderer, not a browser approximation', async () => {
    const api = await harness();
    const widgets = [
      widget('hello', cellsToBox({ col: 0, row: 0, cols: 1, rows: 1 })),
      widget('hello-2', cellsToBox({ col: 2, row: 1, cols: 2, rows: 2 })),
    ];

    const png = await api.dashboard.layouts.previewPng(widgets);

    // The renderer, called directly with the same draft and stored widget data,
    // produces the same bytes; the preview is the panel image.
    const data = await storedWidgetData(api.deps.db, api.clock.now());
    const direct = await render(toRenderLayout({ id: 'preview', widgets }), data);
    expect(Buffer.from(png, 'base64')).toEqual(Buffer.from(direct.png));

    // And it is a real PNG (magic bytes), so an <img> shows panel pixels.
    expect(png.startsWith('data:image/png;base64,')).toBe(false);
    const bytes = Buffer.from(png, 'base64');
    expect(Array.from(bytes.subarray(0, 8))).toEqual([
      137, 80, 78, 71, 13, 10, 26, 10,
    ]);
  });

  it('saves an edit so the device drawing it re-renders on its next poll', async () => {
    const api = await harness();
    const layout = await api.seedLayout({
      id: 'full',
      name: 'Full',
      widgets: [widget('hello', { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT })],
    });
    await deviceOn(api, layout.id);

    const before = await api.device().getFrame();
    expect(before.status).toBe(200);

    const saved = await api.dashboard.layouts.save(layout.id, [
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

  it('refuses an overlapping save, leaving the device frame unchanged', async () => {
    const api = await harness();
    const layout = await api.seedLayout({
      id: 'full',
      name: 'Full',
      widgets: [widget('hello', { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT })],
    });
    await deviceOn(api, layout.id);
    const before = await api.device().getFrame();

    const clash = await api.dashboard.layouts.save(layout.id, [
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

  it('re-renders the device on a settings-only edit', async () => {
    const api = await harness();
    const layout = await api.seedLayout({
      id: 'full',
      name: 'Full',
      widgets: [
        widget('gauge', { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT }, {
          type: 'gauge',
          settings: { provider: 'openrouter' },
        }),
      ],
    });
    await deviceOn(api, layout.id);

    const before = await api.device().getFrame();

    const saved = await api.dashboard.layouts.save(layout.id, [
      widget('gauge', { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT }, {
        type: 'gauge',
        settings: { provider: 'anthropic' },
      }),
    ]);
    expect(saved.ok).toBe(true);

    // The box did not move, but the stored settings are part of the frame's
    // identity, so the device gets the new frame on its next poll.
    const after = await api.device().getFrame({ ifNoneMatch: before.etag! });
    expect(after.status).toBe(200);
    expect(after.etag).not.toBe(before.etag);
  });

  it('saves Weather display choices and re-renders when they change', async () => {
    const api = await harness();
    const full = { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT };
    const layout = await api.seedLayout({
      id: 'weather-layout',
      name: 'Weather',
      widgets: [
        widget('weather', full, {
          type: 'weather',
          settings: { showIcon: false },
        }),
      ],
    });
    await deviceOn(api, layout.id);
    const before = await api.device().getFrame();

    const settings = {
      showIcon: false,
      showPrecipitation: true,
      precipitationStyle: 'line',
    };
    const saved = await api.dashboard.layouts.save(layout.id, [
      widget('weather', full, { type: 'weather', settings }),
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
        widget('gauge', { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT }, {
          type: 'gauge',
          settings: { provider: 'openrouter' },
        }),
      ],
    });
    await deviceOn(api, layout.id);
    const before = await api.device().getFrame();

    const rejected = await api.dashboard.layouts.save(layout.id, [
      widget('gauge', { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT }, {
        type: 'gauge',
        settings: { provider: 'clog' },
      }),
    ]);
    expect(rejected).toEqual(
      expect.objectContaining({
        ok: false,
        reason: 'invalidSettings',
        id: 'gauge',
      }),
    );

    const after = await api.device().getFrame({ ifNoneMatch: before.etag! });
    expect(after.status).toBe(304);
  });
});
