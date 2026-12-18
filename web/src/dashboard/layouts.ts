/**
 * The layout editor's server module (web/SPEC.md → Dashboard screens → Layout
 * editor, → Layout).
 *
 * The grid maths live in {@link import('./layout-grid')} — pure, and safe to run
 * in the editor's browser canvas — and are re-exported here so the device, the
 * tests and the editor all reach them from one place. This module adds the two
 * things that need the server: saving writes the snapped, non-overlapping
 * instances to the layout the device resolves each poll, so a device showing it
 * picks the edit up on its next poll with no invalidation step; and the preview
 * renders the draft through the real frame renderer ({@link render}) with the
 * same stored widget data a device gets, so the editor's canvas is exactly the
 * panel image — never a browser approximation.
 *
 * Determinism matches the renderer's: no network, no wall clock in the grid
 * maths, and the widget-data read takes `now` explicitly.
 */

import type { Db } from '../db/client';
import { storedWidgetData } from '../frame/inputs';
import {
  createLayout,
  getLayout,
  listLayouts,
  toRenderLayout,
  updateLayout,
  type LayoutRecord,
} from '../layouts';
import type { StoredWidgetInstance } from '../layouts/types';
import { WIDGETS, render, type RenderedFrame } from '../rendering';

import { conflictingIds, snapBox } from './layout-grid';

export {
  GRID_CELL_HEIGHT,
  GRID_CELL_WIDTH,
  GRID_COLUMNS,
  GRID_ROWS,
  boxToCells,
  cellsToBox,
  conflictingIds,
  findFreeSpot,
  moveWidget,
  overlaps,
  placeWidget,
  removeWidget,
  resizeWidget,
  setWidgetSettings,
  snapBox,
} from './layout-grid';
export type { GridCells, PlacementResult } from './layout-grid';

/** The layout id a preview renders under; it never reaches the database. */
export const PREVIEW_LAYOUT_ID = 'preview';

/** The result of saving an edited layout. */
export type SaveLayoutResult =
  | { readonly ok: true; readonly layout: LayoutRecord }
  | {
      readonly ok: false;
      readonly reason: 'overlap';
      readonly conflicts: readonly string[];
    }
  | { readonly ok: false; readonly reason: 'notFound' };

/**
 * Saves an edited layout's widget instances, snapping every box and refusing the
 * write when two instances would overlap — so a stored layout is always a legal
 * grid. A device resolves the layout fresh on each poll, so its next poll draws
 * the saved widgets.
 */
export async function saveLayout(
  db: Db,
  layoutId: string,
  widgets: readonly StoredWidgetInstance[],
  now: Date,
): Promise<SaveLayoutResult> {
  const snapped = widgets.map((widget) => ({ ...widget, box: snapBox(widget.box) }));
  const conflicts = conflictingIds(snapped);
  if (conflicts.length > 0) {
    return { ok: false, reason: 'overlap', conflicts };
  }

  const layout = await updateLayout(db, layoutId, { widgets: snapped }, now);
  if (layout === null) {
    return { ok: false, reason: 'notFound' };
  }
  return { ok: true, layout };
}

/**
 * The live preview: the draft's widgets rendered by the real frame renderer with
 * the stored source, settings and gauge data, so the editor shows the exact
 * panel image a device would get. At 1:1; the editor's 2x view is a zoom of
 * these same pixels.
 */
export async function previewWidgets(
  db: Db,
  widgets: readonly StoredWidgetInstance[],
  now: Date,
): Promise<RenderedFrame> {
  const data = await storedWidgetData(db, now);
  return render(toRenderLayout({ id: PREVIEW_LAYOUT_ID, widgets }), data);
}

/**
 * The 1:1 preview as a base64 PNG, the form an `<img>` can show directly in the
 * editor. It is the same pixels {@link previewWidgets} returns.
 */
export async function previewPng(
  db: Db,
  widgets: readonly StoredWidgetInstance[],
  now: Date,
): Promise<string> {
  const frame = await previewWidgets(db, widgets, now);
  return Buffer.from(frame.png).toString('base64');
}

/** One layout as the editor's index shows it. */
export interface LayoutSummary {
  readonly id: string;
  readonly name: string;
  /** How many widget instances the layout holds. */
  readonly widgetCount: number;
  readonly updatedAt: Date;
}

/**
 * Every layout the editor can open, oldest first. It lists shapes for the index
 * (name, widget count, when it was last edited) rather than whole layouts, so
 * the page does not pull every instance into memory.
 */
export async function listLayoutSummaries(db: Db): Promise<LayoutSummary[]> {
  const layouts = await listLayouts(db);
  return layouts.map((layout) => ({
    id: layout.id,
    name: layout.name,
    widgetCount: layout.widgets.length,
    updatedAt: layout.updatedAt,
  }));
}

/** One layout as the editor reads it, or null when there is none with that id. */
export async function getLayoutForEditor(
  db: Db,
  id: string,
): Promise<LayoutRecord | null> {
  return getLayout(db, id);
}

/** Creates an empty layout for the owner to fill in the editor. */
export async function createLayoutForEditor(
  db: Db,
  name: string,
  now: Date,
): Promise<LayoutRecord> {
  return createLayout(db, { name, widgets: [] }, now);
}

/** Renames a layout; false when there is none with that id. */
export async function renameLayoutForEditor(
  db: Db,
  id: string,
  name: string,
  now: Date,
): Promise<boolean> {
  const updated = await updateLayout(db, id, { name }, now);
  return updated !== null;
}

/** A widget type the owner can add to a layout, from the registry. */
export interface WidgetOption {
  /** The registry key stored on the instance, e.g. `weather-precipitation`. */
  readonly type: string;
  /** A short human label for the add menu. */
  readonly label: string;
  /** How many grid columns a fresh instance takes. */
  readonly defaultCols: number;
  /** How many grid rows a fresh instance takes. */
  readonly defaultRows: number;
}

/**
 * Add-menu metadata for each registered widget type. Kept beside the editor
 * because it is presentational: every {@link WIDGETS} key gets an entry, and a
 * new widget appears here as soon as it is registered, with a derived label and
 * a two-by-one default until this table names it.
 */
const WIDGET_METADATA: Readonly<
  Record<string, { readonly label: string; readonly cols: number; readonly rows: number }>
> = {
  hello: { label: 'Hello', cols: 2, rows: 1 },
  calendar: { label: 'Calendar', cols: 2, rows: 3 },
  weather: { label: 'Weather', cols: 2, rows: 2 },
  'weather-precipitation': { label: 'Precipitation', cols: 2, rows: 1 },
  'openrouter-models': { label: 'OpenRouter models', cols: 4, rows: 3 },
};

/** Every widget type the owner can add, in registry order. */
export function widgetOptions(): readonly WidgetOption[] {
  return Object.keys(WIDGETS).map((type) => {
    const meta = WIDGET_METADATA[type];
    return {
      type,
      label: meta?.label ?? humanise(type),
      defaultCols: meta?.cols ?? 2,
      defaultRows: meta?.rows ?? 1,
    };
  });
}

/** `weather-precipitation` → `Weather precipitation`, a fallback label. */
function humanise(type: string): string {
  const words = type.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
