'use server';

/**
 * The Devices page's server action (web/SPEC.md → Dashboard screens → Devices).
 *
 * A thin wrapper: it reads the typed code out of the form, runs the dashboard's
 * real {@link pairDeviceByCode} against the app's database and clock, and hands
 * the result back to the form. A successful claim changes what the page lists,
 * so it revalidates `/devices`; the device itself appears once it collects its
 * token on its next poll (#5).
 */

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import {
  pairDeviceByCode,
  type PairByCodeResult,
} from '@/dashboard/devices';

/** The form's state: untouched, or the outcome of the last submit. */
export type PairFormState = { readonly ok: 'idle' } | PairByCodeResult;

export async function pairDeviceAction(
  _previous: PairFormState,
  formData: FormData,
): Promise<PairFormState> {
  const code = String(formData.get('code') ?? '');
  const deps = await runtimeDeps();
  const result = await pairDeviceByCode(deps.db, code, deps.clock.now());
  if (result.ok) {
    revalidatePath('/devices');
  }
  return result;
}
