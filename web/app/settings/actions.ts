'use server';

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import { applySettingsForm } from '@/dashboard/settings';
import { addCalendarFromForm, removeCalendar } from '@/dashboard/calendars';
import { fetchIcsOverHttp } from '@/calendar';

export type SettingsActionState =
  | { readonly ok: 'idle' }
  | { readonly ok: boolean; readonly message: string };

export async function saveSettingsAction(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const deps = await runtimeDeps();
  const result = await applySettingsForm(deps.db, formData, deps.clock.now());
  if (result.ok) {
    revalidatePath('/settings');
  }
  return { ok: result.ok, message: result.message };
}

export async function addCalendarAction(
  _previous: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const deps = await runtimeDeps();
  const result = await addCalendarFromForm(deps, formData, fetchIcsOverHttp);
  revalidatePath('/settings');
  return result;
}

export async function removeCalendarAction(id: string): Promise<void> {
  const deps = await runtimeDeps();
  await removeCalendar(deps, id);
  revalidatePath('/settings');
}
