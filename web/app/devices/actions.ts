'use server';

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

export async function renameDeviceAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const name = String(formData.get('name') ?? '');
  const deps = await runtimeDeps();
  await renameDevice(deps.db, id, name);
  revalidatePath('/devices');
}

export async function openEmulatorAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const { db, clock } = await runtimeDeps();
  const href = await openEmulator(db, id, clock.now());
  redirect(href ?? '/devices');
}

export async function openInBrowserAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const { db, clock } = await runtimeDeps();
  const href = await openInBrowser(db, id, clock.now());
  redirect(href ?? '/devices');
}

export async function revokeViewLinkAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const { db } = await runtimeDeps();
  await revokeViewLink(db, id);
  revalidatePath('/devices');
}

export async function forceFullRefreshAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const deps = await runtimeDeps();
  await forceFullRefresh(deps.db, id);
  revalidatePath('/devices');
}

export async function removeDeviceAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const deps = await runtimeDeps();
  await removeDevice(deps.db, id);
  revalidatePath('/devices');
}
