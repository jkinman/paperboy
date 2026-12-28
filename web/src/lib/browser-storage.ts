import type { BrowserDeviceStorage } from '../browser-device/core';

export interface BrowserStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  readonly length?: number;
  key?(index: number): string | null;
}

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

export function browserLocalStorage(): BrowserStorageLike | null {
  return safeBrowserStorage();
}
