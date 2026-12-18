/**
 * Auth.js: GitHub sign-in restricted to the owner (web/SPEC.md → Stack → Auth,
 * user story 63). The dashboard and emulator sit behind it; devices and
 * reporters use bearer tokens instead.
 *
 * The policy itself — who counts as the owner — is the pure function in
 * {@link ./owner}; this file only wires it into the `signIn` callback, so a
 * GitHub account off the allow-list is refused (`return false`) rather than
 * given a session.
 */

import type { NextAuthConfig } from 'next-auth';
import GitHub from 'next-auth/providers/github';

import { isAllowedOwner, ownerLogins } from './owner';

/**
 * The Auth.js configuration. Secrets come from the environment (Doppler in
 * production); the development fallback below keeps plain `pnpm dev` working
 * with no setup, exactly like the rest of the app's config.
 */
export function createAuthConfig(
  env: Readonly<Record<string, string | undefined>> = process.env,
): NextAuthConfig {
  return {
    providers: [
      GitHub({
        clientId: env.AUTH_GITHUB_ID,
        clientSecret: env.AUTH_GITHUB_SECRET,
      }),
    ],
    secret: env.AUTH_SECRET ?? developmentSecret(env),
    // Vercel and localhost both terminate TLS in front of the app.
    trustHost: true,
    callbacks: {
      signIn({ profile }) {
        // GitHub reports the account's login in the profile; anything else is
        // refused, including a profile with no login at all.
        const login =
          typeof profile?.login === 'string' ? profile.login : null;
        return isAllowedOwner({ login }, ownerLogins(env));
      },
    },
  };
}

/**
 * A throwaway secret for development, when none is configured. In production a
 * missing `AUTH_SECRET` stays a hard error, so a deployment can never quietly
 * run on a known key.
 */
function developmentSecret(
  env: Readonly<Record<string, string | undefined>>,
): string | undefined {
  return env.NODE_ENV === 'production'
    ? undefined
    : 'paperboy-development-secret-not-for-production';
}
