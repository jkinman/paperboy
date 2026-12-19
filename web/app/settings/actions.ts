'use server';

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import {
  createQuietHours,
  parseDays,
  parseTimeOfDay,
  removeQuietHours,
} from '@/dashboard/quiet-hours';
import { applySettingsForm } from '@/dashboard/settings';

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

export async function removeQuietHoursAction(id: string): Promise<void> {
  const { db } = await runtimeDeps();
  await removeQuietHours(db, id);
  revalidatePath('/settings');
}
