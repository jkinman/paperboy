'use server';

/**
 * The Settings page's server action (web/SPEC.md → Dashboard screens →
 * Settings).
 *
 * A thin wrapper: it runs the Settings module's real form handler against the
 * app's database and clock and hands a sentence back to the form. A successful
 * save changes what the page shows, so it revalidates `/settings`; sources and
 * widgets pick the new values up through their own reads.
 */

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import { applySettingsForm } from '@/dashboard/settings';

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
