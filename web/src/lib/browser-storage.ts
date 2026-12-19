/**
 * Safe browser storage helpers shared by the dashboard shells, emulator
 * registry and tab guard.
 *
 * Browser storage is probed up front so a blocked or missing localStorage
 * never throws mid-use; when it is unavailable the device shells fall back to
 * working in-memory storage for the life of the page.
 */

import type { BrowserDeviceStorage } from '../browser-device/core';

/** The slice of `window.localStorage` the browser storage helpers use. */
export interface BrowserStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /**
   * How many keys are stored, when the storage can be enumerated. Optional so
   * injected test storages need only the read/write slice they use.
   */
  readonly length?: number;
  /** The key at `index`, or null; `window.localStorage` provides it. */
  key?(index: number): string | null;
}

/** An in-memory `BrowserDeviceStorage`: one per tab in tests, and the fallback. */
export function memoryStorage(): BrowserDeviceStorage {
  const values = new Map<string, string>();
  return {
    get: (key) => values.get(key) ?? null,
    set: (key, value) => {
      values.set(key, value);
    },
    remove: (key) => {
      values.delete(key);
    },
  };
}

const PROBE_KEY = 'paperboy.storage.probe';

function defaultLocalStorage(): BrowserStorageLike | null {
  return typeof window === 'undefined' ? null : window.localStorage;
}

/**
 * Probes a browser storage and returns it, or null when it is missing or
 * blocked. The probe writes, reads and removes a small key up front so a
 * blocked storage never throws later.
 */
export function safeBrowserStorage(
  readStorage: () => BrowserStorageLike | null = defaultLocalStorage,
): BrowserStorageLike | null {
  try {
    const storage = readStorage();
    if (storage === null) {
      return null;
    }
    storage.setItem(PROBE_KEY, '1');
    storage.getItem(PROBE_KEY);
    storage.removeItem(PROBE_KEY);
    return storage;
  } catch {
    return null;
  }
}

/**
 * The browser profile's `localStorage`, falling back to working in-memory
 * storage when it is unavailable (server rendering, private mode, blocked
 * storage).
 */
export function browserStorage(
  readStorage: () => BrowserStorageLike | null = defaultLocalStorage,
): BrowserDeviceStorage {
  const storage = safeBrowserStorage(readStorage);
  if (storage === null) {
    return memoryStorage();
  }
  return {
    get: (key) => storage.getItem(key),
    set: (key, value) => storage.setItem(key, value),
    remove: (key) => storage.removeItem(key),
  };
}

/** The browser's localStorage, or null where it is unavailable or blocked. */
export function browserLocalStorage(): BrowserStorageLike | null {
  return safeBrowserStorage();
}
