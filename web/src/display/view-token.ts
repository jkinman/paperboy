/**
 * A view link's token storage (ticket #129, ADR 0013, web/SPEC.md → View links).
 *
 * The token travels in the `/display/<deviceId>#k=<token>&n=<name>` fragment, so
 * Add to Home Screen on iPadOS — whose home-screen apps don't share Safari's
 * storage — captures it, and it outlasts the dashboard session. It is also kept
 * in `localStorage` keyed by the Device id, so reloading the same browser
 * without the fragment still works. The Device's name travels beside it and is
 * kept the same way, so the bare `/display` page can name each Device and the
 * view can title its own tab. The fragment is read, never rewritten: the URL
 * keeps it so the home-screen install captures the token.
 *
 * The helpers are pure over an injected storage slice so they can be tested
 * without a browser; the page supplies `localStorage` and `location.hash`.
 *
 * {@link storedViewLinks} reads the same keys back, so the bare `/display`
 * page can list the Devices this browser holds a link for without inventing a
 * second index.
 */

import type { BrowserStorageLike } from '../lib/browser-storage';

/** The localStorage key one Device's view token is kept under. */
const VIEW_TOKEN_KEY_PREFIX = 'paperboy.view.token.';
/** The localStorage key one Device's view name is kept under. */
const VIEW_NAME_KEY_PREFIX = 'paperboy.view.name.';

/** The localStorage key a Device's view token is kept under. */
export function viewTokenKey(deviceId: string): string {
  return `${VIEW_TOKEN_KEY_PREFIX}${deviceId}`;
}

/** The localStorage key a Device's view name is kept under. */
export function viewNameKey(deviceId: string): string {
  return `${VIEW_NAME_KEY_PREFIX}${deviceId}`;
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
 * The Device name in a URL fragment: `#...&n=<name>`. null when the fragment
 * carries no non-empty `n`. A link minted before names shipped has only `k`, so
 * this is optional and the caller falls back to the id.
 */
export function parseViewName(fragment: string): string | null {
  const raw = fragment.startsWith('#') ? fragment.slice(1) : fragment;
  const name = new URLSearchParams(raw).get('n');
  return name === null || name === '' ? null : name;
}

/** One Device this browser holds a view token for, and the name it was opened under. */
export interface StoredViewLink {
  readonly deviceId: string;
  /** The Device's name when the link carried one; null for an older link. */
  readonly name: string | null;
}

/**
 * The Device ids this browser has a view token for, in storage order. The bare
 * `/display` page lists them and links each to `/display/<deviceId>`. Silent when
 * storage is unavailable or cannot be enumerated.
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

/**
 * The Devices this browser has a view token for, each with the name it was
 * opened under, in storage order. The name is null for a link minted before
 * names shipped, so the page falls back to the Device id.
 */
export function storedViewLinks(
  storage: BrowserStorageLike | null,
): readonly StoredViewLink[] {
  return storedViewDeviceIds(storage).map((deviceId) => ({
    deviceId,
    name: readViewName(storage, deviceId),
  }));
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

/** The name remembered for a Device, or null. */
export function readViewName(
  storage: BrowserStorageLike | null,
  deviceId: string,
): string | null {
  if (storage === null) {
    return null;
  }
  try {
    return storage.getItem(viewNameKey(deviceId));
  } catch {
    return null;
  }
}

/** Remembers a Device's name, silently ignoring storage failures. */
export function writeViewName(
  storage: BrowserStorageLike | null,
  deviceId: string,
  name: string,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(viewNameKey(deviceId), name);
  } catch {
    // A full or blocked storage must not break the view.
  }
}

/** Forgets a Device's token and name (when the link was revoked). */
export function clearViewToken(
  storage: BrowserStorageLike | null,
  deviceId: string,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.removeItem(viewTokenKey(deviceId));
    storage.removeItem(viewNameKey(deviceId));
  } catch {
    // A broken storage must not break the view.
  }
}

/**
 * The token to poll with: the fragment's when present (saved for later), else
 * the one remembered for this Device. A fragment name is saved beside the token
 * too, so a home-screen launch keeps the Device's name. The fragment itself is
 * left untouched.
 */
export function resolveViewToken(options: {
  readonly storage: BrowserStorageLike | null;
  readonly deviceId: string;
  readonly fragment: string;
}): string | null {
  const fromFragment = parseViewToken(options.fragment);
  if (fromFragment !== null) {
    writeViewToken(options.storage, options.deviceId, fromFragment);
    const name = parseViewName(options.fragment);
    if (name !== null) {
      writeViewName(options.storage, options.deviceId, name);
    }
    return fromFragment;
  }
  return readViewToken(options.storage, options.deviceId);
}

/**
 * The name to show for a Device: the fragment's when present (saved for later),
 * else the one remembered. Does not touch the token.
 */
export function resolveViewName(options: {
  readonly storage: BrowserStorageLike | null;
  readonly deviceId: string;
  readonly fragment: string;
}): string | null {
  const fromFragment = parseViewName(options.fragment);
  if (fromFragment !== null) {
    writeViewName(options.storage, options.deviceId, fromFragment);
    return fromFragment;
  }
  return readViewName(options.storage, options.deviceId);
}

