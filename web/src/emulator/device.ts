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
import { EMULATOR_FW_PREFIX } from '../device/kind';
import {
  createEmulatorRegistry,
  EMULATOR_CREDENTIAL_KEYS,
} from './registry';

export * from '../browser-device/core';
export { browserStorage, emulatorEntryState } from './registry';

export const EMULATOR_FW = `${EMULATOR_FW_PREFIX}0.1.0`;

export type EmulatorFetch = BrowserDeviceFetch;

export type EmulatorStorage = BrowserDeviceStorage;

export type EmulatorTimers = BrowserDeviceTimers;

export type EmulatorPhase = BrowserDevicePhase;

export type EmulatorKey = BrowserDeviceKey;

export type EmulatorFrame = BrowserDeviceFrame;

export type EmulatorState = BrowserDeviceState;

export interface EmulatorOptions extends BrowserDeviceConnectionOptions {
  readonly hwId: string;
  readonly fw?: string;
  readonly offline?: boolean;
  readonly batteryMv?: number;
  readonly speed?: number;
}

export type Emulator = BrowserDevice;

export function createEmulator(options: EmulatorOptions): Emulator {
  const { storage, hwId } = options;
  const timers = options.timers ?? realTimers;
  const registry = createEmulatorRegistry(storage);
  return createBrowserDevice({
    fetch: options.fetch,
    storage: registry.storageFor(hwId),
    storageKeys: EMULATOR_CREDENTIAL_KEYS,
    timers,
    fw: options.fw ?? EMULATOR_FW,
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
