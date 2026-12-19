/**
 * Dashboard access (ticket #6, web/SPEC.md → Stack → Auth).
 *
 * Sign-in is GitHub restricted to the owner's account. The decision the server
 * makes — is this GitHub login the owner? — and the routes that decision guards
 * are pure functions, tested here without a browser, GitHub or the network.
 * Next's own routing and the Auth.js handler are wired in `proxy.ts` and
 * `app/api/auth/[...nextauth]/route.ts` from these same functions.
 */

import { describe, expect, it } from 'vitest';

import { createAuthConfig } from '../src/auth/config';
import { isAllowedOwner, ownerLogins } from '../src/auth/owner';
import { isProtectedPath } from '../src/auth/paths';

/** Calls the real Auth.js `signIn` callback with a GitHub profile. */
async function signInVerdict(
  env: Readonly<Record<string, string | undefined>>,
  profile: unknown,
): Promise<boolean> {
  const config = createAuthConfig(env);
  const signIn = config.callbacks?.signIn as unknown as (args: {
    profile?: unknown;
  }) => boolean | Promise<boolean>;
  return signIn({ profile });
}

describe('the owner allow-list', () => {
  it('reads a comma-separated list of logins from the environment', () => {
    expect(ownerLogins({ OWNER_GITHUB_LOGIN: 'jkinman' })).toEqual(['jkinman']);
    expect(ownerLogins({ OWNER_GITHUB_LOGIN: ' jkinman , joel ' })).toEqual([
      'jkinman',
      'joel',
    ]);
    expect(ownerLogins({})).toEqual([]);
  });

  it('admits the owner and refuses anyone else', () => {
    const allowed = ownerLogins({ OWNER_GITHUB_LOGIN: 'jkinman' });

    expect(isAllowedOwner({ login: 'jkinman' }, allowed)).toBe(true);
    expect(isAllowedOwner({ login: 'someone-else' }, allowed)).toBe(false);
  });

  it('matches GitHub logins case-insensitively', () => {
    const allowed = ownerLogins({ OWNER_GITHUB_LOGIN: 'jkinman' });

    expect(isAllowedOwner({ login: 'JKinman' }, allowed)).toBe(true);
  });

  it('refuses when there is no allow-list or no login', () => {
    expect(isAllowedOwner({ login: 'jkinman' }, [])).toBe(false);
    expect(isAllowedOwner({ login: null }, ['jkinman'])).toBe(false);
    expect(isAllowedOwner(null, ['jkinman'])).toBe(false);
  });

  it('is the rule Auth.js signs in with: the owner in, others out', async () => {
    const env = { OWNER_GITHUB_LOGIN: 'jkinman' };

    expect(await signInVerdict(env, { login: 'jkinman' })).toBe(true);
    expect(await signInVerdict(env, { login: 'someone-else' })).toBe(false);
  });
});

describe('the dashboard gate', () => {
  it('guards the dashboard and the emulator', () => {
    expect(isProtectedPath('/')).toBe(true);
    expect(isProtectedPath('/devices')).toBe(true);
    expect(isProtectedPath('/devices/anything')).toBe(true);
    expect(isProtectedPath('/layouts')).toBe(true);
    expect(isProtectedPath('/settings')).toBe(true);
    expect(isProtectedPath('/emulator')).toBe(true);
    expect(isProtectedPath('/emulator/emu-abc123')).toBe(true);
    expect(isProtectedPath('/emulator/emu-1b4e28ba-2fa1')).toBe(true);
    expect(isProtectedPath('/emulator/emu-1234')).toBe(true);
  });

  it('leaves the public browser display routes and their assets open', () => {
    expect(isProtectedPath('/display')).toBe(false);
    expect(isProtectedPath('/display/device_abc')).toBe(false);
    expect(isProtectedPath('/display/display-1b4e28ba')).toBe(false);
    expect(isProtectedPath('/display.webmanifest')).toBe(false);
  });

  it('leaves the device and sign-in APIs public', () => {
    expect(isProtectedPath('/api/v1/frame')).toBe(false);
    expect(isProtectedPath('/api/v1/devices/pair')).toBe(false);
    expect(isProtectedPath('/api/auth/signin')).toBe(false);
    expect(isProtectedPath('/api/auth/callback/github')).toBe(false);
  });

  it('leaves Next.js assets and the install manifest public', () => {
    expect(isProtectedPath('/_next/static/chunk.js')).toBe(false);
    expect(isProtectedPath('/favicon.ico')).toBe(false);
    expect(isProtectedPath('/site.webmanifest')).toBe(false);
    expect(isProtectedPath('/apple-touch-icon.png')).toBe(false);
  });
});
