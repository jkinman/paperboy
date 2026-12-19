import type { BrowserDeviceStorage } from '../browser-device/core';
import {
  createEmulatorRegistry,
  emulatorPath,
  newEmulatorHwId,
  type EmulatorRecord,
} from './registry';

export const CHOOSER_FALLBACK_NAME = 'Unnamed emulator';

export interface DashboardDeviceName {
  readonly hwId: string | null;
  readonly name: string;
}

export interface EmulatorChoice {
  readonly hwId: string;
  readonly name: string;
  readonly paired: boolean;
}

function isPaired(record: EmulatorRecord): boolean {
  return record.token !== null && record.token.length > 0;
}

export function resolveEmulatorChoices(
  records: readonly EmulatorRecord[],
  devices: readonly DashboardDeviceName[],
): EmulatorChoice[] {
  const names = new Map<string, string>();
  for (const device of devices) {
    if (device.hwId === null) {
      continue;
    }
    const name = device.name.trim();
    if (name.length > 0) {
      names.set(device.hwId, name);
    }
  }
  return records.map((record) => ({
    hwId: record.hwId,
    name: names.get(record.hwId) ?? CHOOSER_FALLBACK_NAME,
    paired: isPaired(record),
  }));
}

export function loadEmulatorChoices(
  storage: BrowserDeviceStorage,
  devices: readonly DashboardDeviceName[],
): EmulatorChoice[] {
  return resolveEmulatorChoices(createEmulatorRegistry(storage).list(), devices);
}

export function createNewEmulatorPath(storage: BrowserDeviceStorage): string {
  const hwId = newEmulatorHwId();
  createEmulatorRegistry(storage).ensure(hwId);
  return emulatorPath(hwId);
}
