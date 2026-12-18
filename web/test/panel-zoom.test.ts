/**
 * The panel's fit and zoom maths (the dashboard width fix).
 *
 * The panel is always 800×480. The dashboard shows it either fitted to its
 * box's width (so an 800 px frame never overflows a phone) or at an exact pixel
 * zoom of 1× and 2×. Everything here is pure — no browser, no clock — so the
 * rendered size, the panel-pixels-per-CSS-pixel scale and the pointer → panel
 * mapping can be pinned with plain numbers. The seam is the module's public
 * functions; how a canvas or an <img> then uses them is a rendering detail.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { describe, expect, it } from 'vitest';

import {
  DEFAULT_PANEL_ZOOM,
  PANEL_ZOOMS,
  PANEL_ZOOM_KEY,
  panelScale,
  panelSize,
  pointerToCell,
  pointerToPanel,
  readPanelZoom,
  writePanelZoom,
  zoomLabel,
} from '../src/lib/panel-zoom';

/** An in-memory stand-in for `window.localStorage`. */
function fakeStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  return {
    values,
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
  };
}

describe('the panel zoom options', () => {
  it('offers Fit first, then the exact pixel zooms', () => {
    expect(PANEL_ZOOMS).toEqual(['fit', 1, 2]);
    expect(DEFAULT_PANEL_ZOOM).toBe('fit');
  });

  it('labels each option', () => {
    expect(zoomLabel('fit')).toBe('Fit');
    expect(zoomLabel(1)).toBe('1×');
    expect(zoomLabel(2)).toBe('2×');
  });
});

describe('the rendered panel size', () => {
  it('fits the box width and keeps the panel’s 5:3 aspect ratio', () => {
    expect(panelSize('fit', 640)).toEqual({ width: 640, height: 384 });
    expect(panelSize('fit', 1152)).toEqual({ width: 1152, height: 691.2 });
    // The ratio really is the panel's, whatever the width.
    const fit = panelSize('fit', 480);
    expect(fit.width / fit.height).toBeCloseTo(PANEL_WIDTH / PANEL_HEIGHT);
  });

  it('is never negative, even for a box that is not laid out yet', () => {
    expect(panelSize('fit', 0)).toEqual({ width: 0, height: 0 });
    expect(panelSize('fit', -50)).toEqual({ width: 0, height: 0 });
  });

  it('is exact panel pixels at a numeric zoom, ignoring the box width', () => {
    expect(panelSize(1)).toEqual({ width: PANEL_WIDTH, height: PANEL_HEIGHT });
    expect(panelSize(2)).toEqual({
      width: PANEL_WIDTH * 2,
      height: PANEL_HEIGHT * 2,
    });
    expect(panelSize(2, 640)).toEqual({ width: 1600, height: 960 });
  });
});

describe('the panel scale', () => {
  it('is panel pixels per CSS pixel, from the rendered rectangle', () => {
    // Fitted to a 480 px box (scale 0.6 CSS px per panel px, or 1.667 the
    // other way): both axes agree because the aspect ratio is preserved.
    const scale = panelScale({ width: 480, height: 288 });
    expect(scale.x).toBeCloseTo(800 / 480);
    expect(scale.y).toBeCloseTo(480 / 288);
    expect(scale.x).toBeCloseTo(scale.y);
  });

  it('is zero for a rectangle with no size', () => {
    expect(panelScale({ width: 0, height: 0 })).toEqual({ x: 0, y: 0 });
    expect(panelScale({ width: -10, height: 0 })).toEqual({ x: 0, y: 0 });
  });
});

describe('mapping a pointer onto the panel', () => {
  it('converts client coordinates to panel pixels at a fitted scale', () => {
    // The panel fitted to a 480×288 box: one panel pixel is 0.6 CSS pixels.
    const rect = { left: 0, top: 0, width: 480, height: 288 };
    expect(pointerToPanel(240, 144, rect)).toEqual({ x: 400, y: 240 });
  });

  it('takes the rectangle’s offset into account', () => {
    const rect = { left: 40, top: 20, width: 480, height: 288 };
    expect(pointerToPanel(280, 164, rect)).toEqual({ x: 400, y: 240 });
  });

  it('maps a not-yet-laid-out rectangle to the top-left corner', () => {
    expect(pointerToPanel(100, 100, { left: 0, top: 0, width: 0, height: 0 })).toEqual(
      { x: 0, y: 0 },
    );
  });

  it('finds the grid cell the pointer is over at a fitted scale', () => {
    // Fitted to 480×288 (scale 0.6): cells are 120×96 CSS pixels there.
    const rect = { left: 0, top: 0, width: 480, height: 288 };
    expect(pointerToCell(30, 24, rect)).toEqual({ col: 0, row: 0 });
    expect(pointerToCell(180, 96, rect)).toEqual({ col: 1, row: 1 });
    expect(pointerToCell(300, 264, rect)).toEqual({ col: 2, row: 2 });
  });

  it('clamps a pointer outside the panel to the nearest cell', () => {
    const rect = { left: 0, top: 0, width: 480, height: 288 };
    expect(pointerToCell(600, 400, rect)).toEqual({ col: 3, row: 2 });
    expect(pointerToCell(-30, -24, rect)).toEqual({ col: 0, row: 0 });
  });
});

describe('remembering the owner’s zoom', () => {
  it('round-trips a chosen zoom through storage', () => {
    const storage = fakeStorage();
    writePanelZoom(storage, 2);
    expect(storage.values.get(PANEL_ZOOM_KEY)).toBe('2');
    expect(readPanelZoom(storage)).toBe(2);

    writePanelZoom(storage, 'fit');
    expect(readPanelZoom(storage)).toBe('fit');
  });

  it('reads nothing when no choice was stored', () => {
    expect(readPanelZoom(fakeStorage())).toBeNull();
  });

  it('ignores anything that is not one of the offered zooms', () => {
    for (const stored of ['huge', '0', '1.5', '{}', '', 'null']) {
      expect(readPanelZoom(fakeStorage({ [PANEL_ZOOM_KEY]: stored }))).toBeNull();
    }
  });

  it('never throws when storage is unavailable', () => {
    const hostile = {
      getItem(): string | null {
        throw new Error('no storage');
      },
      setItem(): void {
        throw new Error('no storage');
      },
    };
    expect(readPanelZoom(hostile)).toBeNull();
    expect(() => writePanelZoom(hostile, 1)).not.toThrow();
  });
});
