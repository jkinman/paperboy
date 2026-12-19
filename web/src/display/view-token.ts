/**
 * A view link's token storage (ticket #129, ADR 0013, web/SPEC.md → View links).
 *
 * The token travels in the `/display/<deviceId>#k=<token>` fragment, so Add to
 * Home Screen on iPadOS — whose home-screen apps don't share Safari's storage —
 * captures it, and it outlasts the dashboard session. It is also kept in
 * `localStorage` keyed by the Device id, so reloading the same browser without
 * the fragment still works. The fragment is read, never rewritten: the URL keeps
 * it so the home-screen install captures the token.
 *
 * The helpers are pure over an injected storage slice so they can be tested
 * without a browser; the page supplies `localStorage` and `location.hash`.
 *
 * {@link storedViewDeviceIds} reads the same keys back, so the bare `/display`
 * page can list the Devices this browser holds a link for without inventing a
 * second index.
 */

import type { BrowserStorageLike } from '../lib/browser-storage';

/** The localStorage key one Device's view token is kept under. */
const VIEW_TOKEN_KEY_PREFIX = 'paperboy.view.token.';

/** The localStorage key a Device's view token is kept under. */
export function viewTokenKey(deviceId: string): string {
  return `${VIEW_TOKEN_KEY_PREFIX}${deviceId}`;
}

/**
 * The token in a URL fragment: `#k=<token>`, alone or among other parameters.
 * null when the fragment carries no non-empty `k`.
 */
export function parseViewToken(fragment: string): string | null {
  const raw = fragment.startsWith('#') ? fragment.slice(1) : fragment;
  const token = new URLSearchParams(raw).get('k');
  return token === null || token === '' ? null : token;
}

/**
 * The Device ids this browser has a view token for, in storage order. The bare
 * `/display` page lists them and links each to `/display/<deviceId>`; no name is
 * stored with the token, so the page shows the id. Silent when storage is
 * unavailable or cannot be enumerated.
 */
export function storedViewDeviceIds(
  storage: BrowserStorageLike | null,
): readonly string[] {
  if (storage === null || typeof storage.key !== 'function') {
    return [];
  }
  try {
    const ids: string[] = [];
    const count = storage.length ?? 0;
    for (let index = 0; index < count; index += 1) {
      const key = storage.key(index);
      if (key !== null && key.startsWith(VIEW_TOKEN_KEY_PREFIX)) {
        ids.push(key.slice(VIEW_TOKEN_KEY_PREFIX.length));
      }
    }
    return ids;
  } catch {
    return [];
  }
}

/** The token remembered for a Device, or null. */
export function readViewToken(
  storage: BrowserStorageLike | null,
  deviceId: string,
): string | null {
  if (storage === null) {
    return null;
  }
  try {
    return storage.getItem(viewTokenKey(deviceId));
  } catch {
    return null;
  }
}

/** Remembers a Device's token, silently ignoring storage failures. */
export function writeViewToken(
  storage: BrowserStorageLike | null,
  deviceId: string,
  token: string,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(viewTokenKey(deviceId), token);
  } catch {
    // A full or blocked storage must not break the view.
  }
}

/** Forgets a Device's token (when the link was revoked). */
export function clearViewToken(
  storage: BrowserStorageLike | null,
  deviceId: string,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.removeItem(viewTokenKey(deviceId));
  } catch {
    // A broken storage must not break the view.
  }
}

/**
 * The token to poll with: the fragment's when present (saved for later), else
 * the one remembered for this Device. The fragment itself is left untouched.
 */
export function resolveViewToken(options: {
  readonly storage: BrowserStorageLike | null;
  readonly deviceId: string;
  readonly fragment: string;
}): string | null {
  const fromFragment = parseViewToken(options.fragment);
  if (fromFragment !== null) {
    writeViewToken(options.storage, options.deviceId, fromFragment);
    return fromFragment;
  }
  return readViewToken(options.storage, options.deviceId);
}
