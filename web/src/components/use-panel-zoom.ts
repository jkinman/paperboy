'use client';

import { useCallback, useEffect, useState } from 'react';

import {
  DEFAULT_PANEL_ZOOM,
  readPanelZoom,
  writePanelZoom,
  type PanelZoom,
} from '@/lib/panel-zoom';

export function usePanelZoom(): readonly [PanelZoom, (zoom: PanelZoom) => void] {
  const [zoom, setZoom] = useState<PanelZoom>(DEFAULT_PANEL_ZOOM);

  useEffect(() => {
    try {
      const stored = readPanelZoom(window.localStorage);
      if (stored !== null) {
        setZoom(stored);
      }
    } catch {
    }
  }, []);

  const choose = useCallback((next: PanelZoom) => {
    setZoom(next);
    try {
      writePanelZoom(window.localStorage, next);
    } catch {
    }
  }, []);

  return [zoom, choose] as const;
}
