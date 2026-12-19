'use server';

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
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
