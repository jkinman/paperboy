/**
 * Shared fixtures for the device layout management tests (#115): three visibly
 * different layouts and a device carrying them.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import type { StoredWidgetInstance } from '../src/layouts/types';
import type { ApiHarness } from './api-harness';

/** A stored layout of the hello widget in a box, visibly different per box. */
export function helloWidgets(x: number, w: number): StoredWidgetInstance[] {
  return [{ id: 'hello', type: 'hello', box: { x, y: 0, w, h: PANEL_HEIGHT } }];
}

/** Three visibly different layouts: full, right half, left half. */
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

/** Adds the three layouts to the seeded device, in A, B, C order. */
export async function deviceWithThreeLayouts(api: ApiHarness) {
  const layouts = await threeLayouts(api);
  await api.dashboard.addLayout('dev', layouts.a.id);
  await api.dashboard.addLayout('dev', layouts.b.id);
  await api.dashboard.addLayout('dev', layouts.c.id);
  return layouts;
}
