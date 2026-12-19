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
  memoryStorage,
  type BrowserDevice,
  type BrowserDeviceFetch,
  type BrowserDeviceFrame,
  type BrowserDeviceKey,
  type BrowserDevicePhase,
  type BrowserDeviceState,
  type BrowserDeviceStorage,
  type BrowserDeviceTimers,
} from '../browser-device/core';

export * from '../browser-device/core';

/** The firmware identity the browser display reports. */
export const DISPLAY_FW = 'display/0.1.0';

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

/** The real timers, for the browser. */
const realTimers: DisplayTimers = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => {
    globalThis.clearTimeout(handle as number);
  },
};

/** `pairing` until the token is collected, then `ready`. */
export type DisplayPhase = BrowserDevicePhase;

/** A panel key the browser display can press. */
export type DisplayKey = BrowserDeviceKey;

/** A decoded Frame: the panel's pixels, however the server sent them. */
export type DisplayFrame = BrowserDeviceFrame;

/** Everything the `/display` shell renders from the device. */
export type DisplayState = BrowserDeviceState;

export interface BrowserDisplayOptions {
  /** The browser's `fetch`: the real one, or the in-process routes in a test. */
  readonly fetch: DisplayFetch;
  /** The browser profile's storage. */
  readonly storage: DisplayStorage;
  readonly timers?: DisplayTimers;
  /** A fixed hardware id, for a test that wants a known unit. */
  readonly hwId?: string;
  /** Overrides the firmware identity the display reports. */
  readonly fw?: string;
  /** Starts with the network already simulated as down. */
  readonly offline?: boolean;
  /** Runs the device's clock this many times faster than real time (default 1). */
  readonly speed?: number;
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
  if (typeof window === 'undefined') {
    return memoryStorage();
  }
  try {
    const storage = window.localStorage;
    storage.getItem(TOKEN_KEY);
    return {
      get: (key) => storage.getItem(key),
      set: (key, value) => storage.setItem(key, value),
      remove: (key) => storage.removeItem(key),
    };
  } catch {
    return memoryStorage();
  }
}

/**
 * A random id for this profile's hardware id. `crypto.randomUUID` is missing in
 * a non-secure context (a phone over plain http on a LAN), so fall back to a
 * plain random string; a browser need not be cryptographic here.
 */
function randomId(): string {
  return globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 12);
}

/** Reads this profile's hardware id from storage, or mints and saves one. */
function resolveHwId(storage: DisplayStorage, fixedHwId?: string): string {
  const stored = storage.get(HW_ID_KEY);
  if (stored !== null) {
    return stored;
  }
  const created = fixedHwId ?? `display-${randomId()}`;
  storage.set(HW_ID_KEY, created);
  return created;
}

/** Creates one browser display's device for `/display`. */
export function createBrowserDisplay(
  options: BrowserDisplayOptions,
): BrowserDisplay {
  const { storage } = options;
  const timers = options.timers ?? realTimers;
  return createBrowserDevice({
    fetch: options.fetch,
    storage,
    storageKeys: DISPLAY_STORAGE_KEYS,
    timers,
    fw: options.fw ?? DISPLAY_FW,
    hwId: options.hwId,
    resolveHwId: () => resolveHwId(storage, options.hwId),
    reportBattery: false,
    offline: options.offline,
    speed: options.speed,
  });
}
