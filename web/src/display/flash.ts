/**
 * The browser display's E-ink flash preference and refresh-paint policy
 * (ticket #102; web/SPEC.md → Browser display → Refresh look).
 *
 * Quiet repaint is the default: a new Frame paints immediately, whole panel for
 * full/fast and only its window for partial, with no flash. When the owner
 * turns E-ink flash on, each new Refresh instead plays the emulator's existing
 * refresh animation at normal speed (1×): full flashes black then white before
 * the Frame, fast flashes once, and partial only draws its window.
 *
 * The preference is remembered in the browser profile's `localStorage`, off by
 * default, and read only after mount so server rendering stays deterministic.
 * The paint policy and timer scheduling are pure so they can be pinned without
 * a browser or wall clock; the panel supplies the canvas and browser globals.
 */

import type { FrameWindow, RefreshKind } from 'protocol';

import {
  refreshAnimation,
  type RefreshAnimation,
  type RefreshStep,
} from '../emulator/refresh';
import { WHOLE_PANEL, repaintRegion } from './paint';

/** The localStorage key the owner's E-ink flash choice is remembered under. */
export const EINK_FLASH_KEY = 'paperboy.display.einkFlash';

/** New profiles repaint quietly with no flash. */
export const DEFAULT_EINK_FLASH = false;

/** The slice of localStorage the E-ink flash preference uses. */
export interface EinkFlashStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Reads the E-ink flash preference; off by default and never throws. */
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

/** Remembers the E-ink flash preference, silently ignoring storage failures. */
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
    // A full or blocked storage must not break the display.
  }
}

/** The browser profile's localStorage, or null where unavailable. */
export function browserEinkFlashStorage(): EinkFlashStorage | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const storage = window.localStorage;
    storage.getItem(EINK_FLASH_KEY);
    return {
      getItem: (key) => storage.getItem(key),
      setItem: (key, value) => storage.setItem(key, value),
    };
  } catch {
    return null;
  }
}

/** What a new Frame should paint: immediately (quiet), or as an animation. */
export type FramePaintPlan =
  | { readonly mode: 'immediate'; readonly region: FrameWindow }
  | { readonly mode: 'animated'; readonly animation: RefreshAnimation };

/**
 * Chooses how to paint a Refresh. Off: immediate, whole panel for full/fast and
 * the window for partial. On: the existing refresh animation at 1×.
 */
export function framePaintPlan(
  frame: { readonly refresh: RefreshKind; readonly window?: FrameWindow },
  einkFlash: boolean,
): FramePaintPlan {
  if (!einkFlash) {
    return { mode: 'immediate', region: repaintRegion(frame) };
  }
  return {
    mode: 'animated',
    animation: refreshAnimation(frame.refresh, 1),
  };
}

/** The rectangle one animation step paints: its window or the whole panel. */
export function stepRegion(
  step: Pick<RefreshStep, 'region'>,
  frame: { readonly window?: FrameWindow },
): FrameWindow {
  return step.region === 'window' && frame.window !== undefined
    ? frame.window
    : WHOLE_PANEL;
}

/** The timer functions the paint schedule needs. */
export interface PaintTimers {
  setTimeout(callback: () => void, delayMs: number): number;
  clearTimeout(handle: number): void;
}

/**
 * Schedules an animation's steps and returns the cancel function. Calling it
 * before a step fires clears that step's timer, so a replaced Frame or an
 * unmounted panel never paints a stale step.
 */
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
