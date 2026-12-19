/**
 * The browser display's browser-device shell (web/SPEC.md → Browser display;
 * ticket #98).
 *
 * The browser display is one configuration of the shared browser-device core:
 * `display/0.1.0` firmware, a `display-…` hardware id kept in the browser
 * profile's `localStorage`, profile-wide storage keys and no battery in status
 * reports. The core ({@link ../browser-device/core}) owns the protocol
 * behaviour; this module supplies the shell's browser globals and identity.
 */

import {
  createBrowserDevice,
  realTimers,
  type BrowserDevice,
  type BrowserDeviceConnectionOptions,
  type BrowserDeviceFetch,
  type BrowserDeviceFrame,
  type BrowserDeviceKey,
  type BrowserDevicePhase,
  type BrowserDeviceState,
  type BrowserDeviceStorage,
  type BrowserDeviceTimers,
} from '../browser-device/core';
import {
  BROWSER_DISPLAY_FW_PREFIX,
  BROWSER_DISPLAY_HW_ID_PREFIX,
} from '../device/kind';
import { browserStorage } from '../lib/browser-storage';
import { randomId } from '../lib/random-id';

export * from '../browser-device/core';

/** The firmware identity the browser display reports. */
export const DISPLAY_FW = `${BROWSER_DISPLAY_FW_PREFIX}0.1.0`;

/** The browser-profile keys: one identity per profile, shared by all tabs. */
const TOKEN_KEY = 'paperboy.display.token';
const DEVICE_ID_KEY = 'paperboy.display.deviceId';
const HW_ID_KEY = 'paperboy.display.hwId';
const ETAG_KEY = 'paperboy.display.etag';

const DISPLAY_STORAGE_KEYS = {
  token: TOKEN_KEY,
  deviceId: DEVICE_ID_KEY,
  etag: ETAG_KEY,
} as const;

/** The browser's request, as it makes it (`fetch`'s first two arguments). */
export type DisplayFetch = BrowserDeviceFetch;

/** Profile-wide key/value storage: `localStorage` in a browser. */
export type DisplayStorage = BrowserDeviceStorage;

/** The shell's timers; the browser's `setTimeout` outside tests. */
export type DisplayTimers = BrowserDeviceTimers;

/** `pairing` until the token is collected, then `ready`. */
export type DisplayPhase = BrowserDevicePhase;

/** A panel key the browser display can press. */
export type DisplayKey = BrowserDeviceKey;

/** A decoded Frame: the panel's pixels, however the server sent them. */
export type DisplayFrame = BrowserDeviceFrame;

/** Everything the `/display` shell renders from the device. */
export type DisplayState = BrowserDeviceState;

export interface BrowserDisplayOptions
  extends BrowserDeviceConnectionOptions {
  /** A fixed hardware id, for a test that wants a known unit. */
  readonly hwId?: string;
}

/** The browser device the `/display` shell drives. */
export type BrowserDisplay = BrowserDevice;

/**
 * The browser profile's storage: `localStorage`, shared by every tab in the
 * profile so reloading `/display` resumes the same Device. Where storage is
 * unavailable (server rendering, private mode) the state falls back to memory
 * and lives only as long as the page.
 */
export function displayStorage(): DisplayStorage {
  return browserStorage();
}

/** Reads this profile's hardware id from storage, or mints and saves one. */
function resolveHwId(storage: DisplayStorage, fixedHwId?: string): string {
  const stored = storage.get(HW_ID_KEY);
  if (stored !== null) {
    return stored;
  }
  const created = fixedHwId ?? `${BROWSER_DISPLAY_HW_ID_PREFIX}${randomId()}`;
  storage.set(HW_ID_KEY, created);
  return created;
}

/** Creates one browser display's device for `/display`. */
export function createBrowserDisplay(
  options: BrowserDisplayOptions,
): BrowserDisplay {
  const { storage } = options;
  return createBrowserDevice({
    fetch: options.fetch,
    storage,
    storageKeys: DISPLAY_STORAGE_KEYS,
    timers: options.timers ?? realTimers,
    fw: DISPLAY_FW,
    hwId: options.hwId,
    resolveHwId: () => resolveHwId(storage, options.hwId),
    reportBattery: false,
  });
}
