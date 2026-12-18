/**
 * The layout editor's module (web/SPEC.md → Dashboard screens → Layout editor,
 * → Layout).
 *
 * The panel is a grid of 4 columns x 3 rows of 200x160 px cells, filling the
 * 800x480 panel. This module is where a widget instance is placed on it: an add,
 * a drag or a resize snaps to whole cells, and no two instances are ever allowed
 * to overlap (touching edges are fine, so widgets can tile). The geometry and
 * placement functions are pure, so the editor can show the snapped result of a
 * drag before it is saved.
 *
 * Two more things happen here. Saving writes the snapped, non-overlapping
 * instances to the layout the device resolves each poll, so a device showing it
 * picks the edit up on its next poll with no invalidation step. And the preview
 * renders the draft through the real frame renderer ({@link render}) with the
 * same stored widget data a device gets, so the editor's canvas is exactly the
 * panel image — never a browser approximation.
 *
 * Determinism matches the renderer's: no network, no wall clock in the grid
 * maths, and the widget-data read takes `now` explicitly.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { Db } from '../db/client';
import { storedWidgetData } from '../frame/inputs';
import {
  toRenderLayout,
  updateLayout,
  type LayoutRecord,
} from '../layouts';
import type { StoredWidgetInstance } from '../layouts/types';
import { render, type RenderedFrame, type WidgetBox } from '../rendering';

/** The grid the panel is divided into: 4 columns of 200 px. */
export const GRID_COLUMNS = 4;
/** The grid's rows: 3 of 160 px. */
export const GRID_ROWS = 3;
/** One grid cell's width, in panel pixels. */
export const GRID_CELL_WIDTH = PANEL_WIDTH / GRID_COLUMNS;
/** One grid cell's height, in panel pixels. */
export const GRID_CELL_HEIGHT = PANEL_HEIGHT / GRID_ROWS;

/** The layout id a preview renders under; it never reaches the database. */
export const PREVIEW_LAYOUT_ID = 'preview';

/** A widget's whole-cell placement on the grid. */
export interface GridCells {
  readonly col: number;
  readonly row: number;
  readonly cols: number;
  readonly rows: number;
}

/**
 * The result of adding, moving or resizing a widget. On success it carries the
 * snapped pixel box and the new instance list; on failure the list is unchanged
 * and `conflicts` names the widgets (if any) that were in the way.
 */
export type PlacementResult =
  | {
      readonly ok: true;
      readonly box: WidgetBox;
      readonly widgets: readonly StoredWidgetInstance[];
    }
  | {
      readonly ok: false;
      readonly reason: 'overlap' | 'missing';
      readonly id: string;
      readonly conflicts: readonly string[];
    };

/** The result of saving an edited layout. */
export type SaveLayoutResult =
  | { readonly ok: true; readonly layout: LayoutRecord }
  | {
      readonly ok: false;
      readonly reason: 'overlap';
      readonly conflicts: readonly string[];
    }
  | { readonly ok: false; readonly reason: 'notFound' };

/** The whole-cell placement a pixel box snaps to, kept on the panel. */
export function boxToCells(box: WidgetBox): GridCells {
  const col = clamp(Math.round(box.x / GRID_CELL_WIDTH), 0, GRID_COLUMNS - 1);
  const row = clamp(Math.round(box.y / GRID_CELL_HEIGHT), 0, GRID_ROWS - 1);
  const cols = clamp(Math.round(box.w / GRID_CELL_WIDTH), 1, GRID_COLUMNS - col);
  const rows = clamp(Math.round(box.h / GRID_CELL_HEIGHT), 1, GRID_ROWS - row);
  return { col, row, cols, rows };
}

/** The pixel box for a whole-cell placement. */
export function cellsToBox(cells: GridCells): WidgetBox {
  return {
    x: cells.col * GRID_CELL_WIDTH,
    y: cells.row * GRID_CELL_HEIGHT,
    w: cells.cols * GRID_CELL_WIDTH,
    h: cells.rows * GRID_CELL_HEIGHT,
  };
}

/** A pixel box snapped to the grid and clamped inside the panel. */
export function snapBox(box: WidgetBox): WidgetBox {
  return cellsToBox(boxToCells(box));
}

/** Whether two panel boxes overlap. Touching edges do not. */
export function overlaps(a: WidgetBox, b: WidgetBox): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

/**
 * Adds a widget, or replaces the one with the same id, snapping its box to the
 * grid. Fails without changing anything when the result would overlap another
 * instance.
 */
export function placeWidget(
  widgets: readonly StoredWidgetInstance[],
  instance: StoredWidgetInstance,
): PlacementResult {
  const box = snapBox(instance.box);
  const conflicts = widgets
    .filter((widget) => widget.id !== instance.id && overlaps(box, widget.box))
    .map((widget) => widget.id);
  if (conflicts.length > 0) {
    return { ok: false, reason: 'overlap', id: instance.id, conflicts };
  }

  const placed: StoredWidgetInstance = { ...instance, box };
  const index = widgets.findIndex((widget) => widget.id === instance.id);
  const next =
    index === -1
      ? [...widgets, placed]
      : widgets.map((widget, at) => (at === index ? placed : widget));
  return { ok: true, box, widgets: next };
}

/** Moves a widget to a new (snapped) box, keeping its type and settings. */
export function moveWidget(
  widgets: readonly StoredWidgetInstance[],
  id: string,
  box: WidgetBox,
): PlacementResult {
  return withBox(widgets, id, box);
}

/**
 * Resizes a widget to a new (snapped) box. A resize is a move with a different
 * width and height, so it goes through the same snapping and overlap check.
 */
export function resizeWidget(
  widgets: readonly StoredWidgetInstance[],
  id: string,
  box: WidgetBox,
): PlacementResult {
  return withBox(widgets, id, box);
}

/** Edits one instance's settings. Boxes are unchanged, so nothing can overlap. */
export function setWidgetSettings(
  widgets: readonly StoredWidgetInstance[],
  id: string,
  settings: Readonly<Record<string, unknown>> | undefined,
): readonly StoredWidgetInstance[] {
  return widgets.map((widget) => (widget.id === id ? { ...widget, settings } : widget));
}

/** Removes a widget from the layout. */
export function removeWidget(
  widgets: readonly StoredWidgetInstance[],
  id: string,
): readonly StoredWidgetInstance[] {
  return widgets.filter((widget) => widget.id !== id);
}

/**
 * The first whole-cell placement of `cols` x `rows` that fits among `widgets`,
 * scanning top-left first, or null when none does. Adding a widget uses this so
 * it lands somewhere legal without the owner dragging it first.
 */
export function findFreeSpot(
  widgets: readonly StoredWidgetInstance[],
  cols: number,
  rows: number,
): GridCells | null {
  const width = clamp(cols, 1, GRID_COLUMNS);
  const height = clamp(rows, 1, GRID_ROWS);
  for (let row = 0; row + height <= GRID_ROWS; row += 1) {
    for (let col = 0; col + width <= GRID_COLUMNS; col += 1) {
      const box = cellsToBox({ col, row, cols: width, rows: height });
      if (widgets.every((widget) => !overlaps(box, widget.box))) {
        return { col, row, cols: width, rows: height };
      }
    }
  }
  return null;
}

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

/** The ids of every widget that overlaps another one (either side is named). */
export function conflictingIds(
  widgets: readonly StoredWidgetInstance[],
): readonly string[] {
  const conflicting = new Set<string>();
  for (let a = 0; a < widgets.length; a += 1) {
    for (let b = a + 1; b < widgets.length; b += 1) {
      if (overlaps(widgets[a].box, widgets[b].box)) {
        conflicting.add(widgets[a].id);
        conflicting.add(widgets[b].id);
      }
    }
  }
  return [...conflicting];
}

/** Replaces one instance's box, or reports it missing. */
function withBox(
  widgets: readonly StoredWidgetInstance[],
  id: string,
  box: WidgetBox,
): PlacementResult {
  const found = widgets.find((widget) => widget.id === id);
  if (found === undefined) {
    return { ok: false, reason: 'missing', id, conflicts: [] };
  }
  return placeWidget(widgets, { ...found, box });
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}
