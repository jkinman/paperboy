/**
 * Test-only widgets and layouts for the golden-frame harness. The dither
 * fixture proves the dither path of the quantiser (charts and images) against
 * the threshold path (text and UI) in one reviewable frame.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { Layout, Widget, WidgetBox } from '../src/rendering';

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

/**
 * A value widget: the "one widget's number changes" case the refresh planner
 * diffs. It is a pure function of its data, so a test swaps `data.value` to
 * change exactly one small part of the panel.
 */
export const valueWidget: Widget = (data) => (
  <div
    style={{
      display: 'flex',
      width: '100%',
      height: '100%',
      justifyContent: 'center',
      alignItems: 'center',
      fontSize: 48,
      fontWeight: 600,
      color: '#000000',
    }}
  >
    {String(data.value ?? '')}
  </div>
);

/** One small value widget on an otherwise white panel. */
export const valueLayout: Layout = {
  id: 'value',
  widgets: [
    {
      id: 'value',
      widget: valueWidget,
      box: { x: 24, y: 40, w: 112, h: 64 },
    },
  ],
};

/**
 * A solid block the data can turn black (`block: true`) or leave white, so a
 * test can make the changed bounding box an exact, chosen rectangle.
 */
export const blockWidget: Widget = (data) => (
  <div
    style={{
      display: 'flex',
      width: '100%',
      height: '100%',
      backgroundColor: data.block ? '#000000' : '#ffffff',
    }}
  />
);

/** A layout whose only content, and only possible change, is one block at `box`. */
export function blockLayout(id: string, box: WidgetBox): Layout {
  return {
    id,
    widgets: [{ id: 'block', widget: blockWidget, box }],
  };
}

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
