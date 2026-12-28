import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { StoredWidgetInstance } from '../src/layouts/types';
import type { ApiHarness } from './api-harness';

export function helloWidgets(x: number, w: number): StoredWidgetInstance[] {
  return [{ id: 'hello', type: 'hello', box: { x, y: 0, w, h: PANEL_HEIGHT } }];
}

export async function threeLayouts(api: ApiHarness) {
  const a = await api.seedLayout({
    id: 'a',
    name: 'Alpha',
    widgets: helloWidgets(0, PANEL_WIDTH),
  });
  const b = await api.seedLayout({
    id: 'b',
    name: 'Beta',
    widgets: helloWidgets(PANEL_WIDTH / 2, PANEL_WIDTH / 2),
  });
  const c = await api.seedLayout({
    id: 'c',
    name: 'Gamma',
    widgets: helloWidgets(0, PANEL_WIDTH / 2),
  });
  return { a, b, c };
}

export async function deviceWithThreeLayouts(api: ApiHarness) {
  const layouts = await threeLayouts(api);
  await api.dashboard.addLayout('dev', layouts.a.id);
  await api.dashboard.addLayout('dev', layouts.b.id);
  await api.dashboard.addLayout('dev', layouts.c.id);
  return layouts;
}
