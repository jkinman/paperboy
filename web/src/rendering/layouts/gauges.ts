import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { Layout } from '../types';
import { gaugeSparklineWidget, gaugeWidget } from '../widgets/gauge';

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
