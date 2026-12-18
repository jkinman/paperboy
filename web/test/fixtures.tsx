/**
 * Test-only widgets and layouts for the golden-frame harness. The dither
 * fixture proves the dither path of the quantiser (charts and images) against
 * the threshold path (text and UI) in one reviewable frame.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { Layout, Widget } from '../src/rendering';

/** A black-to-white ramp: bands when thresholded, a smooth wash when dithered. */
export const gradientWidget: Widget = () => (
  <div
    style={{
      display: 'flex',
      width: '100%',
      height: '100%',
      backgroundImage: 'linear-gradient(to right, #000000, #ffffff)',
    }}
  />
);

/**
 * Two halves of the same gradient: the left is dithered (as a chart or image
 * would be), the right is thresholded (as UI bands would be).
 */
export const gradientLayout: Layout = {
  id: 'gradient',
  widgets: [
    {
      id: 'dither',
      widget: gradientWidget,
      box: { x: 0, y: 0, w: PANEL_WIDTH / 2, h: PANEL_HEIGHT },
      quantise: 'dither',
    },
    {
      id: 'threshold',
      widget: gradientWidget,
      box: { x: PANEL_WIDTH / 2, y: 0, w: PANEL_WIDTH / 2, h: PANEL_HEIGHT },
      quantise: 'threshold',
    },
  ],
};

/** The same hello text, but as a different widget, to prove the diff is readable. */
export const goodbyeWidget: Widget = () => (
  <div
    style={{
      display: 'flex',
      width: '100%',
      height: '100%',
      justifyContent: 'center',
      alignItems: 'center',
      fontSize: 72,
      fontWeight: 600,
      color: '#000000',
    }}
  >
    goodbye
  </div>
);
