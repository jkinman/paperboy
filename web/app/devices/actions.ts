'use server';

/**
 * The Devices page's server actions (web/SPEC.md → Dashboard screens →
 * Devices).
 *
 * Thin wrappers: they read the device id (and, for rename, the new name) out of
 * the form and run the dashboard's real module against the app's database.
 * Every action that changes what the page shows revalidates `/devices`; Open in
 * browser and Open emulator instead redirect to the page they open. The device
 * observes the effect on its next poll.
 */

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';

import { runtimeDeps } from '@/api/runtime';
import {
  forceFullRefresh,
  openEmulator,
  openInBrowser,
  pairDeviceByCode,
  renameDevice,
  type PairByCodeResult,
} from '@/dashboard/devices';
import { removeDevice } from '@/device/devices';
import { revokeViewLink } from '@/device/view-links';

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

/** Renames a device from the inline name form. */
export async function renameDeviceAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const name = String(formData.get('name') ?? '');
  const deps = await runtimeDeps();
  await renameDevice(deps.db, id, name);
  revalidatePath('/devices');
}

/** Opens an emulator's own page, pre-authorized to resume its existing Device. */
export async function openEmulatorAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const { db, clock } = await runtimeDeps();
  const href = await openEmulator(db, id, clock.now());
  redirect(href ?? '/devices');
}

/**
 * Opens one Device as a browser view (#128, ADR 0013): mints a view link and
 * lands on `/display/<deviceId>#k=<token>&n=<name>`, with the token in the
 * fragment so it never reaches server logs and the Device's name beside it so the
 * view can title itself. Opening a view never creates a Device.
 */
export async function openInBrowserAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const { db, clock } = await runtimeDeps();
  const href = await openInBrowser(db, id, clock.now());
  redirect(href ?? '/devices');
}

/** Revokes one view link, so its next view request gets a `401` (#128). */
export async function revokeViewLinkAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const { db } = await runtimeDeps();
  await revokeViewLink(db, id);
  revalidatePath('/devices');
}

/** Asks for the device's next poll to be a full refresh. */
export async function forceFullRefreshAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const deps = await runtimeDeps();
  await forceFullRefresh(deps.db, id);
  revalidatePath('/devices');
}

/** Removes a device, so its next request gets a `401` and it re-pairs. */
export async function removeDeviceAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const deps = await runtimeDeps();
  await removeDevice(deps.db, id);
  revalidatePath('/devices');
}
