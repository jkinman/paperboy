import {
  createBrowserDevice,
  realTimers,
  type BrowserDevice,
  type BrowserDeviceFetch,
  type BrowserDeviceState,
  type BrowserDeviceStorage,
  type BrowserDeviceTimers,
} from '../browser-device/core';
import { EMULATOR_FW_PREFIX, EMULATOR_HW_ID_PREFIX } from '../device/kind';
import { randomId } from '../lib/random-id';

export * from '../browser-device/core';
export { browserStorage } from '../lib/browser-storage';

export const EMULATOR_FW = `${EMULATOR_FW_PREFIX}0.1.0`;

export const EMULATOR_HW_ID_KEY = 'paperboy.emulator.hwId';

export const EMULATOR_CREDENTIAL_KEYS = {
  token: 'paperboy.emulator.token',
  deviceId: 'paperboy.emulator.deviceId',
  etag: 'paperboy.emulator.etag',
} as const;

export function newEmulatorHwId(): string {
  return `${EMULATOR_HW_ID_PREFIX}${randomId()}`;
}

export function emulatorHwId(storage: BrowserDeviceStorage): string {
  const stored = storage.get(EMULATOR_HW_ID_KEY);
  if (stored !== null) {
    return stored;
  }
  const hwId = newEmulatorHwId();
  storage.set(EMULATOR_HW_ID_KEY, hwId);
  return hwId;
}

export interface EmulatorOptions {
  readonly fetch: BrowserDeviceFetch;
  readonly storage: BrowserDeviceStorage;
  readonly timers?: BrowserDeviceTimers;
}

export type EmulatorStorage = BrowserDeviceStorage;

export type Emulator = BrowserDevice;

export type EmulatorState = BrowserDeviceState;

export function createEmulator(options: EmulatorOptions): Emulator {
  const { storage } = options;
  return createBrowserDevice({
    fetch: options.fetch,
    storage,
    storageKeys: EMULATOR_CREDENTIAL_KEYS,
    timers: options.timers ?? realTimers,
    fw: EMULATOR_FW,
    resolveHwId: () => emulatorHwId(storage),
    forgetHwId: () => storage.remove(EMULATOR_HW_ID_KEY),
  });
}
