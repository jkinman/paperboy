/**
 * The OpenRouter models layout: the per-model spend table filling the panel. It
 * is the fixed arrangement the widget's golden frames render (ticket #85).
 *
 * The table stays `threshold` so the model names, shares and spends are crisp.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { Layout } from '../types';
import { openRouterModelsWidget } from '../widgets/openrouter-models';

export const openRouterModelsLayout: Layout = {
  id: 'openrouter-models',
  widgets: [
    {
      id: 'openrouter-models',
      widget: openRouterModelsWidget,
      type: 'openrouter-models',
      box: { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT },
      quantise: 'threshold',
    },
  ],
};
