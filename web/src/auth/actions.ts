'use server';

/**
 * Signing the owner out (web/SPEC.md → Dashboard screens).
 *
 * A server action so the dashboard shell's button needs no client JavaScript;
 * Auth.js clears the session cookie and the dashboard proxy sends the next
 * request to the sign-in page.
 */

import { signOut } from './index';

export async function signOutAction(): Promise<void> {
  await signOut({ redirectTo: '/api/auth/signin' });
}
