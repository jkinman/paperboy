'use server';

/**
 * The Reporters screen's server actions (web/SPEC.md → Dashboard screens →
 * Reporters).
 *
 * Thin wrappers over the ingest module's reporter store: create a machine's
 * token (the plaintext is returned once, for the owner to paste into the
 * reporter on that machine) and revoke one. Each revalidates the page so the
 * list re-renders.
 */

import { revalidatePath } from 'next/cache';

import { runtimeDeps } from '@/api/runtime';
import { createReporter, revokeReporter } from '@/ingest';

/** The create form's state: untouched, a fresh token to copy, or an error. */
export type CreateReporterFormState =
  | { readonly status: 'idle' }
  | { readonly status: 'created'; readonly name: string; readonly token: string }
  | { readonly status: 'error'; readonly message: string };

/** Creates a reporter token and hands back the plaintext, shown once. */
export async function createReporterAction(
  _previous: CreateReporterFormState,
  formData: FormData,
): Promise<CreateReporterFormState> {
  const name = String(formData.get('name') ?? '');
  const { db, clock } = await runtimeDeps();
  try {
    const created = await createReporter(db, name, clock.now());
    revalidatePath('/reporters');
    return { status: 'created', name: created.name, token: created.token };
  } catch (cause) {
    return {
      status: 'error',
      message: cause instanceof Error ? cause.message : 'Could not create token',
    };
  }
}

/** Revokes a reporter, so its machine's next push is a `401`. */
export async function revokeReporterAction(formData: FormData): Promise<void> {
  const id = String(formData.get('id') ?? '');
  const { db } = await runtimeDeps();
  await revokeReporter(db, id);
  revalidatePath('/reporters');
}
