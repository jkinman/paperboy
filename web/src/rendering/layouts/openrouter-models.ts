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
