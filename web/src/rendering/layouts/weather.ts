/**
 * The weather layout: one Weather widget filling the panel, with the default
 * display choices. It is the fixed arrangement the weather golden frames render
 * (ticket #20).
 *
 * The widget reports sub-regions so the chart dithers while the words above
 * stay `threshold` (crisp), per web/SPEC.md → Frame renderer.
 */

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
