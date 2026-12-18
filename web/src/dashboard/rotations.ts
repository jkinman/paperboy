/**
 * The Rotations screen's server-side actions (web/SPEC.md → Dashboard screens →
 * Rotations, → Modules → Device state machine).
 *
 * Like the Devices page module, this is the dashboard-facing face of the
 * layout/rotation store: it lists the small shapes the page renders and wraps
 * the store's writes, so the page has no query logic. It takes the database and
 * the clock as arguments, so tests drive it against an in-memory database and a
 * fake clock, then poll as a device to see the effect.
 */

import {
  createRotation as createRotationInStore,
  listLayouts as listLayoutsInStore,
  listRotations as listRotationsInStore,
  renameRotation as renameRotationInStore,
  reorderRotation as reorderRotationInStore,
  setLayoutDwell as setLayoutDwellInStore,
  DEFAULT_DWELL_SECONDS,
} from '../layouts';
import type { Db } from '../db/client';

export { DEFAULT_DWELL_SECONDS };

/** The bounds a per-layout dwell override may take, in seconds. */
export const MIN_DWELL_SECONDS = 10;
export const MAX_DWELL_SECONDS = 24 * 60 * 60;

/** A layout the create form can offer. */
export interface LayoutOption {
  readonly id: string;
  readonly name: string;
}

/** One layout's place in a rotation, as the screen shows it. */
export interface RotationEntryView {
  readonly layoutId: string;
  readonly layoutName: string;
  readonly position: number;
  /** The dwell it actually gets, in seconds. */
  readonly dwellSeconds: number;
  /** The override, or null when it uses the five-minute default. */
  readonly dwellOverride: number | null;
}

/** A rotation and its ordered layouts, as the screen shows it. */
export interface RotationView {
  readonly id: string;
  readonly name: string;
  readonly layouts: RotationEntryView[];
}

/** Every rotation, oldest first, with its ordered layouts. */
export async function listRotations(db: Db): Promise<RotationView[]> {
  const rotations = await listRotationsInStore(db);
  return rotations.map((rotation) => ({
    id: rotation.id,
    name: rotation.name,
    layouts: rotation.entries.map((entry) => ({
      layoutId: entry.layoutId,
      layoutName: entry.layoutName,
      position: entry.position,
      dwellSeconds: entry.dwellSeconds,
      dwellOverride: entry.dwellOverride,
    })),
  }));
}

/** Every layout the owner can put in a rotation, in a stable order. */
export async function listLayoutOptions(db: Db): Promise<LayoutOption[]> {
  const layouts = await listLayoutsInStore(db);
  return layouts.map((layout) => ({ id: layout.id, name: layout.name }));
}

/** Creates a rotation with its layouts in the given order. */
export async function createRotation(
  db: Db,
  name: string,
  layoutIds: readonly string[],
  now: Date,
): Promise<RotationView> {
  const rotation = await createRotationInStore(db, { name, layoutIds }, now);
  return {
    id: rotation.id,
    name: rotation.name,
    layouts: rotation.entries.map((entry) => ({
      layoutId: entry.layoutId,
      layoutName: entry.layoutName,
      position: entry.position,
      dwellSeconds: entry.dwellSeconds,
      dwellOverride: entry.dwellOverride,
    })),
  };
}

/** Sets a rotation's layouts to `orderedLayoutIds`, in that order. */
export async function reorderRotation(
  db: Db,
  rotationId: string,
  orderedLayoutIds: readonly string[],
  now: Date,
): Promise<void> {
  await reorderRotationInStore(db, rotationId, orderedLayoutIds, now);
}

/** Sets or clears one layout's dwell override in a rotation. */
export async function setLayoutDwell(
  db: Db,
  rotationId: string,
  layoutId: string,
  dwellSeconds: number | null,
  now: Date,
): Promise<void> {
  await setLayoutDwellInStore(db, rotationId, layoutId, dwellSeconds, now);
}

/** Renames a rotation. */
export async function renameRotation(
  db: Db,
  rotationId: string,
  name: string,
  now: Date,
): Promise<void> {
  await renameRotationInStore(db, rotationId, name, now);
}

/**
 * A dwell field in seconds: empty clears the override; unparseable or
 * out-of-range input is ignored and clears it too (the form's number input is
 * validated anyway).
 */
export function parseDwell(raw: string): number | null {
  if (raw === '') {
    return null;
  }
  const seconds = Math.round(Number(raw));
  if (
    !Number.isFinite(seconds) ||
    seconds < MIN_DWELL_SECONDS ||
    seconds > MAX_DWELL_SECONDS
  ) {
    return null;
  }
  return seconds;
}
