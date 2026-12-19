import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { Layout, Widget, WidgetBox } from '../src/rendering';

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

export function blockLayout(id: string, box: WidgetBox): Layout {
  return {
    id,
    widgets: [{ id: 'block', widget: blockWidget, box }],
  };
}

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
