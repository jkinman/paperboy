/**
 * The weather layout: the conditions words over the 24-hour precipitation
 * chart, filling the panel. It is the fixed arrangement the weather golden
 * frames render (ticket #20).
 *
 * The chart is marked `dither` so it quantises as a chart while the words above
 * stay `threshold` (crisp), per web/SPEC.md → Frame renderer.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { Layout } from '../types';
import {
  weatherConditionsWidget,
  weatherPrecipitationWidget,
} from '../widgets/weather';

/** How much of the panel the conditions words take; the rest is the chart. */
const CONDITIONS_HEIGHT = 170;

export const weatherLayout: Layout = {
  id: 'weather',
  widgets: [
    {
      id: 'weather-conditions',
      widget: weatherConditionsWidget,
      type: 'weather',
      box: { x: 0, y: 0, w: PANEL_WIDTH, h: CONDITIONS_HEIGHT },
      quantise: 'threshold',
    },
    {
      id: 'weather-precipitation',
      widget: weatherPrecipitationWidget,
      type: 'weather-precipitation',
      box: {
        x: 0,
        y: CONDITIONS_HEIGHT,
        w: PANEL_WIDTH,
        h: PANEL_HEIGHT - CONDITIONS_HEIGHT,
      },
      quantise: 'dither',
    },
  ],
};
