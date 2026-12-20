'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { runtimeDeps } from '@/api/runtime';
import {
  createLayoutForEditor,
  previewPng,
  renameLayoutForEditor,
  saveLayout,
} from '@/layouts';
import type { StoredWidgetInstance } from '@/layouts/types';
import { refreshSourceNow } from '@/sources/refresh';
import { TODO_SOURCE_ID } from '@/todo';

export interface SaveLayoutState {
  readonly ok: boolean;
  readonly message: string;
}

export type PreviewLayoutState =
  | { readonly ok: true; readonly png: string }
  | { readonly ok: false; readonly message: string };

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

export async function saveLayoutAction(
  layoutId: string,
  widgets: readonly StoredWidgetInstance[],
): Promise<SaveLayoutState> {
  if (!isWidgetDraft(widgets)) {
    return { ok: false, message: 'That draft is not a valid set of widgets.' };
  }
  const { db, clock, sources, fetchers } = await runtimeDeps();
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
  if (result.layout.widgets.some((widget) => widget.type === 'todo')) {
    await refreshSourceNow({
      db,
      now: clock.now(),
      sources,
      fetchers,
      id: TODO_SOURCE_ID,
    });
  }
  revalidatePath(`/layouts/${layoutId}`);
  revalidatePath('/layouts');
  return { ok: true, message: 'Saved.' };
}

export async function previewLayoutAction(
  widgets: readonly StoredWidgetInstance[],
): Promise<PreviewLayoutState> {
  if (!isWidgetDraft(widgets)) {
    return { ok: false, message: 'That draft is not a valid set of widgets.' };
  }
  const { db, clock } = await runtimeDeps();
  return { ok: true, png: await previewPng(db, widgets, clock.now()) };
}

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
