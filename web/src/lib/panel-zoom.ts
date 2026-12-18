/**
 * The panel's fit and zoom maths (web/SPEC.md → Device emulator, → Dashboard
 * screens → Layout editor).
 *
 * The panel is always 800×480. Everywhere the dashboard shows it — the
 * emulator's fake panel, the layout editor's canvas and preview, a device's
 * thumbnail — it is shown either **fit** to its box's width (the default, so a
 * full 800 px panel never overflows a phone) or at an exact pixel zoom of 1× or
 * 2×. This module holds the pure maths behind that, so it can be pinned with
 * plain numbers instead of a browser: a rectangle and a pointer in, panel
 * pixels and a grid cell out.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import {
  GRID_CELL_HEIGHT,
  GRID_CELL_WIDTH,
  GRID_COLUMNS,
  GRID_ROWS,
} from '../dashboard/layout-grid';
import { clamp } from './clamp';

/** How the panel is scaled: fit the box's width, or N× exact panel pixels. */
export type PanelZoom = 'fit' | 1 | 2;

/** The zooms offered to the owner, Fit first because it is the default. */
export const PANEL_ZOOMS: readonly PanelZoom[] = ['fit', 1, 2];

/** The zoom a fresh page starts at. */
export const DEFAULT_PANEL_ZOOM: PanelZoom = 'fit';

/** The storage key the owner's chosen zoom is remembered under. */
export const PANEL_ZOOM_KEY = 'paperboy.panelZoom';

/** A zoom option's button label. */
export function zoomLabel(zoom: PanelZoom): string {
  return zoom === 'fit' ? 'Fit' : `${zoom}×`;
}

/** The zoom a stored string names, or null when it names none of them. */
function parsePanelZoom(value: string): PanelZoom | null {
  return PANEL_ZOOMS.find((zoom) => String(zoom) === value) ?? null;
}

/** A width and height in CSS pixels. */
export interface PanelSize {
  readonly width: number;
  readonly height: number;
}

/**
 * The size the panel renders at. Fit takes the box's width and keeps the
 * panel's aspect ratio; a numeric zoom is exact panel pixels, whatever the box
 * (it may be wider, and then the box scrolls).
 */
export function panelSize(zoom: PanelZoom, boxWidth = 0): PanelSize {
  if (zoom === 'fit') {
    const width = Math.max(0, boxWidth);
    return { width, height: (width * PANEL_HEIGHT) / PANEL_WIDTH };
  }
  return { width: PANEL_WIDTH * zoom, height: PANEL_HEIGHT * zoom };
}

/** The rectangle a pointer event is measured against, in CSS pixels. */
export interface PanelRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** A point on the panel, in panel pixels (0..PANEL_WIDTH, 0..PANEL_HEIGHT). */
export interface PanelPoint {
  readonly x: number;
  readonly y: number;
}

/** A cell of the 4×3 layout grid. */
export interface GridCell {
  readonly col: number;
  readonly row: number;
}

/**
 * Panel pixels per CSS pixel, in each axis, for a rendered panel rectangle.
 * This is the layout editor's drag maths: a movement in CSS pixels times this
 * scale is the movement in panel pixels, so a drag stays correct at any zoom,
 * including Fit on a phone.
 */
export function panelScale(rect: {
  readonly width: number;
  readonly height: number;
}): PanelPoint {
  return {
    x: rect.width <= 0 ? 0 : PANEL_WIDTH / rect.width,
    y: rect.height <= 0 ? 0 : PANEL_HEIGHT / rect.height,
  };
}

/**
 * Maps a pointer's client coordinates onto panel pixels through the rendered
 * rectangle. A rectangle with no size (not laid out yet) maps to the top-left
 * corner rather than dividing by zero.
 */
export function pointerToPanel(
  clientX: number,
  clientY: number,
  rect: PanelRect,
): PanelPoint {
  const scale = panelScale(rect);
  return {
    x: (clientX - rect.left) * scale.x,
    y: (clientY - rect.top) * scale.y,
  };
}

/** The grid cell a pointer is over, clamped to the panel. */
export function pointerToCell(
  clientX: number,
  clientY: number,
  rect: PanelRect,
): GridCell {
  const point = pointerToPanel(clientX, clientY, rect);
  return {
    col: clamp(Math.floor(point.x / GRID_CELL_WIDTH), 0, GRID_COLUMNS - 1),
    row: clamp(Math.floor(point.y / GRID_CELL_HEIGHT), 0, GRID_ROWS - 1),
  };
}

/** Per-tab or per-browser storage, as `window.localStorage` provides it. */
export interface ZoomStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * The zoom the owner last chose, or null when none is stored or the value is
 * not a zoom we offer. It never throws: storage may be unavailable (private
 * mode, a server render). Call it after mount, never during render.
 */
export function readPanelZoom(storage: ZoomStorage): PanelZoom | null {
  try {
    const stored = storage.getItem(PANEL_ZOOM_KEY);
    return stored === null ? null : parsePanelZoom(stored);
  } catch {
    return null;
  }
}

/** Remembers the owner's zoom, silently doing nothing if storage refuses. */
export function writePanelZoom(storage: ZoomStorage, zoom: PanelZoom): void {
  try {
    storage.setItem(PANEL_ZOOM_KEY, String(zoom));
  } catch {
    // A full or blocked storage must not break the page.
  }
}
