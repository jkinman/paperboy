/**
 * The dashboard gate (web/SPEC.md → Stack → Auth, user story 63).
 *
 * Every request that is not the device/reporter API or a static asset must
 * carry an owner session; without one it is sent to Auth.js's sign-in page,
 * with a `callbackUrl` so the owner lands where they meant to go. The decision
 * itself is {@link isProtectedPath}, which the tests exercise directly.
 *
 * Next 16 calls this file convention `proxy` (it replaced `middleware`); it
 * runs on every matched request before the route does.
 */

import { auth } from './src/auth';
import { isProtectedPath } from './src/auth/paths';

export default auth((request) => {
  if (request.auth != null || !isProtectedPath(request.nextUrl.pathname)) {
    return;
  }

  const signIn = new URL('/api/auth/signin', request.nextUrl.origin);
  signIn.searchParams.set(
    'callbackUrl',
    `${request.nextUrl.pathname}${request.nextUrl.search}`,
  );
  return Response.redirect(signIn);
});

export const config = {
  // Run everywhere except Next's own static/image routes, which are public and
  // hot; `isProtectedPath` decides the rest.
  matcher: ['/((?!_next/static|_next/image).*)'],
};
