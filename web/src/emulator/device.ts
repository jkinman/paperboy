/**
 * The emulator's browser-device shell (web/SPEC.md → Device emulator; tickets
 * #96 and #99).
 *
 * The emulator is one configuration of the shared browser-device core:
 * `emulator/0.1.0` firmware, an addressable `emu-…` hardware id (`/emulator/<hwId>`),
 * a record in `localStorage` keyed by that id, and battery reporting enabled.
 * The core ({@link ../browser-device/core}) owns the protocol behaviour; this
 * module supplies the shell's browser globals and keeps the emulator's existing
 * API.
 */

import {
  createBrowserDevice,
  type BrowserDevice,
  type BrowserDeviceFetch,
  type BrowserDeviceFrame,
  type BrowserDeviceKey,
  type BrowserDevicePhase,
  type BrowserDeviceState,
  type BrowserDeviceStorage,
  type BrowserDeviceTimers,
} from '../browser-device/core';
import {
  createEmulatorRegistry,
  EMULATOR_CREDENTIAL_KEYS,
} from './registry';

export * from '../browser-device/core';
export { browserStorage, emulatorEntryState } from './registry';

/** The firmware version the emulator reports; like a device it always sends one. */
export const EMULATOR_FW = 'emulator/0.1.0';

/** The shell's request, as the browser makes it (`fetch`'s first two arguments). */
export type EmulatorFetch = BrowserDeviceFetch;

/** The profile's key/value storage: `localStorage` in a browser, memory in tests. */
export type EmulatorStorage = BrowserDeviceStorage;

/**
 * The emulator's timers; the browser's `setTimeout` outside tests. The callback
 * may return its promise, which a browser ignores and a test can await.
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
  /** The emulator's `fetch`: the browser's, or the in-process routes in a test. */
  readonly fetch: EmulatorFetch;
  /**
   * The browser profile's shared key/value storage (`localStorage`, or a
   * memory stand-in in tests and when storage is blocked). The emulator keeps
   * its own record in it, keyed by {@link hwId}.
   */
  readonly storage: EmulatorStorage;
  /** The addressable hardware id from `/emulator/<hwId>` (`emu-…`). */
  readonly hwId: string;
  readonly timers?: EmulatorTimers;
  /** Overrides the firmware version the emulator reports. */
  readonly fw?: string;
  /** Starts with the network already simulated as down. */
  readonly offline?: boolean;
  /** The fake battery voltage to report, in millivolts. */
  readonly batteryMv?: number;
  /** Runs the emulator's clock this many times faster than real time (default 1). */
  readonly speed?: number;
}

/** The browser device the emulator panel drives. */
export type Emulator = BrowserDevice;

/** Creates one addressable emulator's device. */
export function createEmulator(options: EmulatorOptions): Emulator {
  const { storage, hwId } = options;
  const timers = options.timers ?? realTimers;
  const registry = createEmulatorRegistry(storage);
  return createBrowserDevice({
    fetch: options.fetch,
    // The core's credential keys are mapped onto this emulator's saved record.
    storage: registry.storageFor(hwId),
    storageKeys: EMULATOR_CREDENTIAL_KEYS,
    timers,
    fw: options.fw ?? EMULATOR_FW,
    // The shell resolves the addressable id when it starts, so the server
    // snapshot stays storage-free and carries no browser-only value.
    resolveHwId: () => {
      registry.ensure(hwId);
      return hwId;
    },
    reportBattery: true,
    batteryMv: options.batteryMv,
    offline: options.offline,
    speed: options.speed,
  });
}
