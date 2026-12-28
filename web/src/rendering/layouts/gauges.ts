import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { Layout } from '../types';
import { gaugeWidget } from '../widgets/gauge';

export const gaugesLayout: Layout = {
  id: 'gauges',
  widgets: [
    {
      id: 'gauges',
      widget: gaugeWidget,
      type: 'gauge',
      box: { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT },
      quantise: 'threshold',
    },
  ],
};
