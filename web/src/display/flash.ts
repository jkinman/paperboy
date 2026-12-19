import type { FrameWindow, RefreshKind } from 'protocol';

import {
  refreshAnimation,
  type RefreshAnimation,
  type RefreshStep,
} from '../emulator/refresh';
import { browserLocalStorage } from '../lib/browser-storage';
import { refreshRegion } from './paint';

export const EINK_FLASH_KEY = 'paperboy.display.einkFlash';

export const DEFAULT_EINK_FLASH = false;

export interface EinkFlashStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function readEinkFlash(storage: EinkFlashStorage | null): boolean {
  if (storage === null) {
    return DEFAULT_EINK_FLASH;
  }
  try {
    return storage.getItem(EINK_FLASH_KEY) === '1';
  } catch {
    return DEFAULT_EINK_FLASH;
  }
}

export function writeEinkFlash(
  storage: EinkFlashStorage | null,
  enabled: boolean,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(EINK_FLASH_KEY, enabled ? '1' : '0');
  } catch {
  }
}

export function browserEinkFlashStorage(): EinkFlashStorage | null {
  return browserLocalStorage();
}

export type FramePaintPlan =
  | { readonly mode: 'immediate'; readonly region: FrameWindow }
  | { readonly mode: 'animated'; readonly animation: RefreshAnimation };

export function framePaintPlan(
  frame: { readonly refresh: RefreshKind; readonly window?: FrameWindow },
  einkFlash: boolean,
): FramePaintPlan {
  if (!einkFlash) {
    return { mode: 'immediate', region: refreshRegion(frame) };
  }
  return {
    mode: 'animated',
    animation: refreshAnimation(frame.refresh, 1),
  };
}

export interface PaintTimers {
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(handle: number): void;
}

export function scheduleRefresh(
  animation: RefreshAnimation,
  timers: PaintTimers,
  paint: (step: RefreshStep) => void,
): () => void {
  const handles = animation.steps.map((step) =>
    timers.setTimeout(() => paint(step), step.atMs),
  );
  return () => {
    for (const handle of handles) {
      timers.clearTimeout(handle);
    }
  };
}
