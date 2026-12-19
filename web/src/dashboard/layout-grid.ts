import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { StoredWidgetInstance } from '../layouts/types';
import { clamp } from '../lib/clamp';
import type { WidgetBox } from '../rendering/types';

export const GRID_COLUMNS = 4;
export const GRID_ROWS = 3;
export const GRID_CELL_WIDTH = PANEL_WIDTH / GRID_COLUMNS;
export const GRID_CELL_HEIGHT = PANEL_HEIGHT / GRID_ROWS;

export interface GridCells {
  readonly col: number;
  readonly row: number;
  readonly cols: number;
  readonly rows: number;
}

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

export function boxToCells(box: WidgetBox): GridCells {
  const col = clamp(Math.round(box.x / GRID_CELL_WIDTH), 0, GRID_COLUMNS - 1);
  const row = clamp(Math.round(box.y / GRID_CELL_HEIGHT), 0, GRID_ROWS - 1);
  const cols = clamp(Math.round(box.w / GRID_CELL_WIDTH), 1, GRID_COLUMNS - col);
  const rows = clamp(Math.round(box.h / GRID_CELL_HEIGHT), 1, GRID_ROWS - row);
  return { col, row, cols, rows };
}

export function cellsToBox(cells: GridCells): WidgetBox {
  return {
    x: cells.col * GRID_CELL_WIDTH,
    y: cells.row * GRID_CELL_HEIGHT,
    w: cells.cols * GRID_CELL_WIDTH,
    h: cells.rows * GRID_CELL_HEIGHT,
  };
}

export function snapBox(box: WidgetBox): WidgetBox {
  return cellsToBox(boxToCells(box));
}

export function overlaps(a: WidgetBox, b: WidgetBox): boolean {
  return (
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  );
}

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

export function moveWidget(
  widgets: readonly StoredWidgetInstance[],
  id: string,
  box: WidgetBox,
): PlacementResult {
  return withBox(widgets, id, box);
}

export function resizeWidget(
  widgets: readonly StoredWidgetInstance[],
  id: string,
  box: WidgetBox,
): PlacementResult {
  return withBox(widgets, id, box);
}

export function setWidgetSettings(
  widgets: readonly StoredWidgetInstance[],
  id: string,
  settings: Readonly<Record<string, unknown>> | undefined,
): readonly StoredWidgetInstance[] {
  return widgets.map((widget) => (widget.id === id ? { ...widget, settings } : widget));
}

export function removeWidget(
  widgets: readonly StoredWidgetInstance[],
  id: string,
): readonly StoredWidgetInstance[] {
  return widgets.filter((widget) => widget.id !== id);
}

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
