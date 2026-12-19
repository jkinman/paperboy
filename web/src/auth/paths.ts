/**
 * Which routes the dashboard gate guards (web/SPEC.md → Stack → Auth).
 *
 * Everything the owner sees is private: the dashboard pages and `/emulator`.
 * The public `/display` browser display pairs with a device token like firmware
 * (ADR 0011), and `/display/<deviceId>` shows one Device through a view link
 * (ADR 0013), so both stay outside the dashboard session. The device and
 * reporter APIs authenticate with bearer tokens instead of a session, and
 * Auth.js serves its own sign-in under `/api/auth`, so those must stay
 * reachable while signed out. Kept as a pure function so the gate's decision is
 * tested directly; `proxy.ts` applies it to every request.
 */

/** URL prefixes (with `/api` itself handled below) that never need a session. */
const PUBLIC_PREFIXES = ['/api/', '/_next/', '/display/'] as const;

/** Paths that are public exactly, neither prefix nor file. */
const PUBLIC_PATHS = [
  '/api',
  '/favicon.ico',
  '/robots.txt',
  '/display',
] as const;

/**
 * Whether a request path needs an owner session. Static files (anything with a
 * dot in its last segment) are public too, so fonts, images and icons load on
 * the sign-in page.
 */
export function isProtectedPath(pathname: string): boolean {
  if (PUBLIC_PATHS.includes(pathname as (typeof PUBLIC_PATHS)[number])) {
    return false;
  }
  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    return false;
  }
  const lastSegment = pathname.slice(pathname.lastIndexOf('/') + 1);
  if (lastSegment.includes('.')) {
    return false;
  }
  return true;
}
