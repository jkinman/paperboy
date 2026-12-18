/**
 * The gauge layout: the AI gas gauges over this week's drain sparkline, filling
 * the panel. It is the fixed arrangement the gauge golden frames render
 * (ticket #24).
 *
 * The sparkline is marked `dither` so it quantises as a chart while the gauges
 * above stay `threshold` (crisp text), per web/SPEC.md → Frame renderer.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { Layout } from '../types';
import { gaugeSparklineWidget, gaugeWidget } from '../widgets/gauge';

/** How much of the panel the gauge figures take; the rest is the sparkline. */
const GAUGES_HEIGHT = 272;

export const gaugesLayout: Layout = {
  id: 'gauges',
  widgets: [
    {
      id: 'gauges',
      widget: gaugeWidget,
      type: 'gauge',
      box: { x: 0, y: 0, w: PANEL_WIDTH, h: GAUGES_HEIGHT },
      quantise: 'threshold',
    },
    {
      id: 'gauges-sparkline',
      widget: gaugeSparklineWidget,
      type: 'gauge-sparkline',
      box: {
        x: 0,
        y: GAUGES_HEIGHT,
        w: PANEL_WIDTH,
        h: PANEL_HEIGHT - GAUGES_HEIGHT,
      },
      quantise: 'dither',
    },
  ],
};
