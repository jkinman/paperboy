/**
 * The app's Auth.js instance (web/SPEC.md → Stack → Auth).
 *
 * `handlers` serve `/api/auth/*` (the GitHub callback and the sign-in page's
 * POSTs); `auth` reads the session in server components, server actions and the
 * dashboard proxy; `signIn`/`signOut` start and end it.
 */

import NextAuth from 'next-auth';

import { createAuthConfig } from './config';

export const { handlers, auth, signIn, signOut } = NextAuth(createAuthConfig());
