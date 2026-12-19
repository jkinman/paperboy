/**
 * Which part of the panel a browser-display Refresh repaints (web/SPEC.md →
 * Browser display → Refresh look; ticket #98).
 *
 * Quiet repaint draws the new Frame immediately, with no e-ink flash delay. A
 * full or fast Refresh repaints the whole panel; a partial Refresh repaints
 * only its window, leaving the rest of the retained Frame untouched.
 */

import {
  PANEL_HEIGHT,
  PANEL_WIDTH,
  type FrameWindow,
  type RefreshKind,
} from 'protocol';

/** The whole 800×480 panel. */
export const WHOLE_PANEL: FrameWindow = {
  x: 0,
  y: 0,
  w: PANEL_WIDTH,
  h: PANEL_HEIGHT,
};

/** The rectangle of the panel a Frame's Refresh repaints. */
export function repaintRegion(frame: {
  readonly refresh: RefreshKind;
  readonly window?: FrameWindow;
}): FrameWindow {
  if (frame.refresh === 'partial' && frame.window !== undefined) {
    return frame.window;
  }
  return WHOLE_PANEL;
}
