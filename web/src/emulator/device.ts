/**
 * The emulator's browser-device shell (web/SPEC.md → Device emulator; ticket
 * #96).
 *
 * The emulator is one configuration of the shared browser-device core:
 * `emulator/0.1.0` firmware, an `emu-…` hardware id kept in the tab's
 * `sessionStorage`, the emulator's storage keys and battery reporting enabled.
 * The core ({@link ../browser-device/core}) owns the protocol behaviour; this
 * module supplies the shell's browser globals and keeps the emulator's existing
 * API.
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

/** The firmware version the emulator reports; like a device it always sends one. */
export const EMULATOR_FW = 'emulator/0.1.0';

/** The tab's session keys. */
const TOKEN_KEY = 'paperboy.emulator.token';
const DEVICE_ID_KEY = 'paperboy.emulator.deviceId';
const HW_ID_KEY = 'paperboy.emulator.hwId';
const ETAG_KEY = 'paperboy.emulator.etag';

const EMULATOR_STORAGE_KEYS = {
  token: TOKEN_KEY,
  deviceId: DEVICE_ID_KEY,
  etag: ETAG_KEY,
} as const;

/** The tab's request, as the browser makes it (`fetch`'s first two arguments). */
export type EmulatorFetch = BrowserDeviceFetch;

/** Per-tab key/value storage: `sessionStorage` in a browser. */
export type EmulatorStorage = BrowserDeviceStorage;

/**
 * A tab's timers; the browser's `setTimeout` outside tests. The callback may
 * return its promise, which a browser ignores and a test can await.
 */
export type EmulatorTimers = BrowserDeviceTimers;

/** The real timers, for the browser. */
export const realTimers: EmulatorTimers = {
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (handle) => {
    globalThis.clearTimeout(handle as number);
  },
};

/** `pairing` until the token is collected, then `ready`. */
export type EmulatorPhase = BrowserDevicePhase;

/**
 * A panel key the emulator can press. `next` and `mode` are the server-side
 * buttons (Key1 and Key2); `full` is Key3's short press, which is local.
 */
export type EmulatorKey = BrowserDeviceKey;

/** A decoded frame: the panel's pixels, however the server sent them. */
export type EmulatorFrame = BrowserDeviceFrame;

/** Everything the fake panel and the request log render. */
export type EmulatorState = BrowserDeviceState;

export interface EmulatorOptions {
  /** The tab's `fetch`: the browser's, or the in-process routes in a test. */
  readonly fetch: EmulatorFetch;
  /** The tab's storage. */
  readonly storage: EmulatorStorage;
  readonly timers?: EmulatorTimers;
  /** A fixed hardware id, for a test that wants a known unit. */
  readonly hwId?: string;
  /** Overrides the firmware version the emulator reports. */
  readonly fw?: string;
  /** Starts with the network already simulated as down. */
  readonly offline?: boolean;
  /** The fake battery voltage to report, in millivolts. */
  readonly batteryMv?: number;
  /** Runs the tab's clock this many times faster than real time (default 1). */
  readonly speed?: number;
}

/** The browser device the emulator panel drives. */
export type Emulator = BrowserDevice;

/**
 * The tab's storage: `sessionStorage`, which browsers scope to one tab, so two
 * open tabs are two devices. Where storage is unavailable (server rendering,
 * private mode) the state falls back to memory and lives only as long as the
 * page.
 */
export function tabStorage(): EmulatorStorage {
  if (typeof window === 'undefined') {
    return memoryStorage();
  }
  try {
    const storage = window.sessionStorage;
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
 * A random id for this tab's hardware id. `crypto.randomUUID` is missing in a
 * non-secure context — the emulator run from a phone over a plain http LAN
 * address — so fall back to a plain random string; a browser need not be
 * cryptographic here.
 */
function randomId(): string {
  return globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2, 12);
}

/** Reads this tab's hardware id from storage, or mints and saves one. */
function resolveHwId(storage: EmulatorStorage, fixedHwId?: string): string {
  const stored = storage.get(HW_ID_KEY);
  if (stored !== null) {
    return stored;
  }
  const created = fixedHwId ?? `emu-${randomId()}`;
  storage.set(HW_ID_KEY, created);
  return created;
}

/** Creates one tab's device. */
export function createEmulator(options: EmulatorOptions): Emulator {
  const { storage } = options;
  const timers = options.timers ?? realTimers;
  return createBrowserDevice({
    fetch: options.fetch,
    storage,
    storageKeys: EMULATOR_STORAGE_KEYS,
    timers,
    fw: options.fw ?? EMULATOR_FW,
    hwId: options.hwId,
    resolveHwId: () => resolveHwId(storage, options.hwId),
    reportBattery: true,
    batteryMv: options.batteryMv,
    offline: options.offline,
    speed: options.speed,
  });
}
