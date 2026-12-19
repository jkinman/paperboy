'use server';

/**
 * The Layout editor screens' server actions (web/SPEC.md → Dashboard screens →
 * Layout editor).
 *
 * Thin wrappers: each reads its form (or its draft) and runs the editor module
 * against the app's database and clock. Saving and previewing take the whole
 * draft as an argument rather than a form, because the canvas holds it in state
 * between edits; the module does the snapping, the overlap check and the real
 * render, so the tests drive it directly through the harness seam and then poll
 * as a device.
 */

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { runtimeDeps } from '@/api/runtime';
import {
  createLayoutForEditor,
  previewPng,
  renameLayoutForEditor,
  saveLayout,
} from '@/dashboard/layouts';
import type { StoredWidgetInstance } from '@/layouts/types';

/** The outcome of a save, as the canvas shows it. */
export interface SaveLayoutState {
  readonly ok: boolean;
  readonly message: string;
}

/** The outcome of a preview render: the 1:1 PNG, or why it could not be drawn. */
export type PreviewLayoutState =
  | { readonly ok: true; readonly png: string }
  | { readonly ok: false; readonly message: string };

/** Creates an empty layout from the "New layout" form and opens it. */
export async function createLayoutAction(formData: FormData): Promise<void> {
  const raw = String(formData.get('name') ?? '').trim();
  const { db, clock } = await runtimeDeps();
  const layout = await createLayoutForEditor(
    db,
    raw === '' ? 'Untitled layout' : raw,
    clock.now(),
  );
  revalidatePath('/layouts');
  redirect(`/layouts/${layout.id}`);
}

/** Renames a layout from the editor's title form. */
export async function renameLayoutAction(
  layoutId: string,
  formData: FormData,
): Promise<void> {
  const name = String(formData.get('name') ?? '').trim();
  if (name !== '') {
    const { db, clock } = await runtimeDeps();
    await renameLayoutForEditor(db, layoutId, name, clock.now());
  }
  revalidatePath(`/layouts/${layoutId}`);
  revalidatePath('/layouts');
}

/**
 * Saves the canvas's draft: the module snaps every box and refuses an overlap,
 * and a saved layout is what the device resolves on its next poll.
 */
export async function saveLayoutAction(
  layoutId: string,
  widgets: readonly StoredWidgetInstance[],
): Promise<SaveLayoutState> {
  if (!isWidgetDraft(widgets)) {
    return { ok: false, message: 'That draft is not a valid set of widgets.' };
  }
  const { db, clock } = await runtimeDeps();
  const result = await saveLayout(db, layoutId, widgets, clock.now());
  if (!result.ok) {
    return {
      ok: false,
      message:
        result.reason === 'overlap'
          ? `Those widgets overlap (${result.conflicts.join(', ')}).`
          : result.reason === 'invalidSettings'
            ? `Invalid settings for ${result.id}: ${result.message}.`
            : 'That layout no longer exists.',
    };
  }
  revalidatePath(`/layouts/${layoutId}`);
  revalidatePath('/layouts');
  return { ok: true, message: 'Saved.' };
}

/** Renders the draft through the real frame renderer and returns its PNG. */
export async function previewLayoutAction(
  widgets: readonly StoredWidgetInstance[],
): Promise<PreviewLayoutState> {
  if (!isWidgetDraft(widgets)) {
    return { ok: false, message: 'That draft is not a valid set of widgets.' };
  }
  const { db, clock } = await runtimeDeps();
  return { ok: true, png: await previewPng(db, widgets, clock.now()) };
}

/** A cheap shape check so a malformed draft cannot reach the grid maths. */
function isWidgetDraft(value: unknown): value is StoredWidgetInstance[] {
  return (
    Array.isArray(value) &&
    value.every((widget) => {
      if (typeof widget !== 'object' || widget === null) {
        return false;
      }
      const candidate = widget as Partial<StoredWidgetInstance>;
      const box = candidate.box as Record<string, unknown> | undefined;
      return (
        typeof candidate.id === 'string' &&
        typeof candidate.type === 'string' &&
        typeof box === 'object' &&
        box !== null &&
        ['x', 'y', 'w', 'h'].every(
          (key) => typeof (box as Record<string, unknown>)[key] === 'number',
        )
      );
    })
  );
}
