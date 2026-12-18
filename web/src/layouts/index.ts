/**
 * The layout and rotation module: stored layouts, rotations and their dwells.
 *
 * `store.ts` is the deep module; this is its public face, so the device state
 * machine and the Rotations screen import from `../layouts` rather than reaching
 * into the store.
 */

export {
  DEFAULT_DWELL_SECONDS,
  createLayout,
  createRotation,
  defaultRotationId,
  getLayout,
  getRotation,
  getRotationEntries,
  listLayouts,
  listRotations,
  renameRotation,
  reorderRotation,
  setLayoutDwell,
  toRenderLayout,
  updateLayout,
} from './store';
export type {
  LayoutRecord,
  NewLayout,
  NewRotation,
  RotationEntry,
  RotationRecord,
} from './store';
export type { StoredLayoutData, StoredWidgetInstance } from './types';
