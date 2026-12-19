import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import {
  GRID_CELL_HEIGHT,
  GRID_CELL_WIDTH,
  GRID_COLUMNS,
  GRID_ROWS,
} from '../dashboard/layout-grid';
import { clamp } from './clamp';

export type PanelZoom = 'fit' | 1 | 2;

export const PANEL_ZOOMS: readonly PanelZoom[] = ['fit', 1, 2];

export const DEFAULT_PANEL_ZOOM: PanelZoom = 'fit';

export const PANEL_ZOOM_KEY = 'paperboy.panelZoom';

export function zoomLabel(zoom: PanelZoom): string {
  return zoom === 'fit' ? 'Fit' : `${zoom}×`;
}

function parsePanelZoom(value: string): PanelZoom | null {
  return PANEL_ZOOMS.find((zoom) => String(zoom) === value) ?? null;
}

export interface PanelSize {
  readonly width: number;
  readonly height: number;
}

export function panelSize(zoom: PanelZoom, boxWidth = 0): PanelSize {
  if (zoom === 'fit') {
    const width = Math.max(0, boxWidth);
    return { width, height: (width * PANEL_HEIGHT) / PANEL_WIDTH };
  }
  return { width: PANEL_WIDTH * zoom, height: PANEL_HEIGHT * zoom };
}

export interface PanelRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface PanelPoint {
  readonly x: number;
  readonly y: number;
}

export interface GridCell {
  readonly col: number;
  readonly row: number;
}

export function panelScale(rect: {
  readonly width: number;
  readonly height: number;
}): PanelPoint {
  return {
    x: rect.width <= 0 ? 0 : PANEL_WIDTH / rect.width,
    y: rect.height <= 0 ? 0 : PANEL_HEIGHT / rect.height,
  };
}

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

export interface ZoomStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readPanelZoom(storage: ZoomStorage): PanelZoom | null {
  try {
    const stored = storage.getItem(PANEL_ZOOM_KEY);
    return stored === null ? null : parsePanelZoom(stored);
  } catch {
    return null;
  }
}

export function writePanelZoom(storage: ZoomStorage, zoom: PanelZoom): void {
  try {
    storage.setItem(PANEL_ZOOM_KEY, String(zoom));
  } catch {
  }
}
