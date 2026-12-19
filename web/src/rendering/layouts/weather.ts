import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { Layout } from '../types';
import { weatherWidget } from '../widgets/weather';

export const weatherLayout: Layout = {
  id: 'weather',
  widgets: [
    {
      id: 'weather',
      widget: weatherWidget,
      type: 'weather',
      box: { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT },
    },
  ],
};
