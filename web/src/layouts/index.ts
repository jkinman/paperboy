/**
 * The layout module: stored layouts and their widget instances.
 *
 * `store.ts` is the deep module; this is its public face, so the device, the
 * dashboard and the layout editor import from `../layouts` rather than reaching
 * into the store.
 */

export {
  DEFAULT_DWELL_SECONDS,
  createLayout,
  getLayout,
  listLayouts,
  toRenderLayout,
  updateLayout,
} from './store';
export type { LayoutRecord, NewLayout } from './store';
export type { StoredLayoutData, StoredWidgetInstance } from './types';
