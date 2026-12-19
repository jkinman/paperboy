/**
 * A random id for browser-side identities (display, emulator and tab ids).
 *
 * `crypto.randomUUID` is missing in a non-secure context — the dashboard and
 * displays may run from a phone over a plain http LAN address — so fall back to
 * a plain random string; a browser need not be cryptographic here.
 */
export function randomId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`
  );
}
