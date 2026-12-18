/**
 * The hello layout: one hello widget filling the 800x480 panel. It's the fixed
 * input the golden-frame test renders.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { Layout } from '../types';
import { helloWidget } from '../widgets/hello';

export const helloLayout: Layout = {
  id: 'hello',
  widgets: [
    {
      id: 'hello',
      widget: helloWidget,
      type: 'hello',
      box: { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT },
    },
  ],
};
