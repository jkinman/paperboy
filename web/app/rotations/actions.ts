'use server';

/**
 * The Rotations screen's server actions (web/SPEC.md → Dashboard screens →
 * Rotations).
 *
 * Each action is a thin wrapper: it reads the form, calls the dashboard's real
 * rotation module against the app's database and clock, and revalidates the page
 * so the list re-renders. The work itself is in `src/dashboard/rotations.ts`, so
 * tests drive that directly and then poll as a device.
 */

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import {
  createRotation,
  listRotations,
  parseDwell,
  renameRotation,
  reorderRotation,
  setLayoutDwell,
} from '@/dashboard/rotations';

/** Creates a rotation from the named layouts, in the order they were chosen. */
export async function createRotationAction(formData: FormData): Promise<void> {
  const name = String(formData.get('name') ?? '').trim();
  const layoutIds = formData
    .getAll('layoutIds')
    .map((value) => String(value))
    .filter((value) => value !== '');

  if (name !== '' && layoutIds.length > 0) {
    const { db, clock } = await runtimeDeps();
    await createRotation(db, name, layoutIds, clock.now());
  }
  revalidatePath('/rotations');
}

/** Renames a rotation. */
export async function renameRotationAction(
  rotationId: string,
  formData: FormData,
): Promise<void> {
  const name = String(formData.get('name') ?? '').trim();
  if (name !== '') {
    const { db, clock } = await runtimeDeps();
    await renameRotation(db, rotationId, name, clock.now());
  }
  revalidatePath('/rotations');
}

/** Moves one layout one place up or down within its rotation. */
export async function moveLayoutAction(
  rotationId: string,
  layoutId: string,
  direction: 'up' | 'down',
): Promise<void> {
  const { db, clock } = await runtimeDeps();
  const rotation = (await listRotations(db)).find(
    (candidate) => candidate.id === rotationId,
  );
  if (rotation === undefined) {
    revalidatePath('/rotations');
    return;
  }

  const order = rotation.layouts.map((entry) => entry.layoutId);
  const index = order.indexOf(layoutId);
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index !== -1 && target >= 0 && target < order.length) {
    [order[index], order[target]] = [order[target], order[index]];
    await reorderRotation(db, rotationId, order, clock.now());
  }
  revalidatePath('/rotations');
}

/** Sets or clears the dwell override on one layout in a rotation. */
export async function setDwellAction(
  rotationId: string,
  layoutId: string,
  formData: FormData,
): Promise<void> {
  const raw = String(formData.get('dwellSeconds') ?? '').trim();
  const { db, clock } = await runtimeDeps();
  await setLayoutDwell(db, rotationId, layoutId, parseDwell(raw), clock.now());
  revalidatePath('/rotations');
}
