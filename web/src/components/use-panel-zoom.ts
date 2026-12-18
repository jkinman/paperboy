'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  DEFAULT_PANEL_ZOOM,
  readPanelZoom,
  writePanelZoom,
  type PanelZoom,
} from '@/lib/panel-zoom';

/**
 * The owner's chosen panel zoom, defaulting to Fit. The remembered choice is
 * read only after mount and never during render, so the server and the first
 * client render agree (no hydration mismatch, and the storage is not touched on
 * the server). `choose` updates the page and remembers the choice.
 */
export function usePanelZoom(): readonly [PanelZoom, (zoom: PanelZoom) => void] {
  const [zoom, setZoom] = useState<PanelZoom>(DEFAULT_PANEL_ZOOM);

  useEffect(() => {
    try {
      const stored = readPanelZoom(window.localStorage);
      if (stored !== null) {
        setZoom(stored);
      }
    } catch {
      // Storage can be blocked entirely (private mode); keep the Fit default.
    }
  }, []);

  const choose = useCallback((next: PanelZoom) => {
    setZoom(next);
    try {
      writePanelZoom(window.localStorage, next);
    } catch {
      // The page still changes; the choice just is not remembered.
    }
  }, []);

  return [zoom, choose] as const;
}
