'use server';

/**
 * The Settings page's server actions (web/SPEC.md → Dashboard screens →
 * Settings).
 *
 * A thin wrapper: it runs the Settings module's real form handler against the
 * app's database and clock and hands a sentence back to the form. A successful
 * save changes what the page shows, so it revalidates `/settings`; sources and
 * widgets pick the new values up through their own reads. Quiet-hours actions
 * parse the weekly window and call the dashboard's quiet-hours module.
 */

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import {
  createQuietHours,
  parseDays,
  parseTimeOfDay,
  removeQuietHours,
} from '@/dashboard/quiet-hours';
import { applySettingsForm } from '@/dashboard/settings';
import { addCalendarFromForm, removeCalendar } from '@/dashboard/calendars';
import { fetchIcsOverHttp } from '@/calendar';

/** The form's state: untouched, or the outcome of the last save. */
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

/** Creates a quiet-hours window from the new-quiet-hours form. */
export async function createQuietHoursAction(formData: FormData): Promise<void> {
  const layoutId = String(formData.get('layoutId') ?? '').trim();
  const name = String(formData.get('name') ?? '').trim() || 'Night';
  const startMinute = parseTimeOfDay(String(formData.get('startMinute') ?? ''));
  const endMinute = parseTimeOfDay(String(formData.get('endMinute') ?? ''));
  const days = parseDays(formData.getAll('days').map((value) => String(value)));

  if (
    layoutId !== '' &&
    startMinute !== null &&
    endMinute !== null &&
    days !== 0
  ) {
    const { db, clock } = await runtimeDeps();
    await createQuietHours(
      db,
      { name, layoutId, days, startMinute, endMinute },
      clock.now(),
    );
  }
  revalidatePath('/settings');
}

/** Deletes a quiet-hours window. */
export async function removeQuietHoursAction(id: string): Promise<void> {
  const { db } = await runtimeDeps();
  await removeQuietHours(db, id);
  revalidatePath('/settings');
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
