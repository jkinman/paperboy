/**
 * The `/emulator` chooser's record resolution (ticket #103; web/SPEC.md →
 * Device emulator).
 *
 * The chooser lists the emulators saved in this browser. Each saved record
 * carries its hardware id and paired/unpaired state; the dashboard Device name
 * is resolved from the owner's Device list (passed from the protected server
 * page) keyed by hardware id, so a renamed Device shows its latest name and an
 * emulator with no matching dashboard Device still reads cleanly.
 */

import type { BrowserDeviceStorage } from '../browser-device/core';
import {
  createEmulatorRegistry,
  emulatorPath,
  newEmulatorHwId,
  type EmulatorRecord,
} from './registry';

/** The name shown when no dashboard Device matches a saved emulator's hwId. */
export const CHOOSER_FALLBACK_NAME = 'Unnamed emulator';

/** The slice of a dashboard Device the chooser matches names against. */
export interface DashboardDeviceName {
  readonly hwId: string | null;
  readonly name: string;
}

/** One saved emulator as the chooser lists it. */
export interface EmulatorChoice {
  readonly hwId: string;
  /** The dashboard Device name, or {@link CHOOSER_FALLBACK_NAME} when unknown. */
  readonly name: string;
  /** Whether this browser holds a token for the emulator. */
  readonly paired: boolean;
}

function isPaired(record: EmulatorRecord): boolean {
  return record.token !== null && record.token.length > 0;
}

/** Resolves the chooser's entries from saved records and the dashboard Devices. */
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

/** Reads the saved emulator records from `storage` and resolves their names. */
export function loadEmulatorChoices(
  storage: BrowserDeviceStorage,
  devices: readonly DashboardDeviceName[],
): EmulatorChoice[] {
  return resolveEmulatorChoices(createEmulatorRegistry(storage).list(), devices);
}

/**
 * Creates a brand-new emulator: mints a fresh `emu-…` id, saves its tokenless
 * record in this browser so its URL enters normal pairing, and returns its
 * `/emulator/<hwId>` path.
 */
export function createNewEmulatorPath(storage: BrowserDeviceStorage): string {
  const hwId = newEmulatorHwId();
  createEmulatorRegistry(storage).ensure(hwId);
  return emulatorPath(hwId);
}
