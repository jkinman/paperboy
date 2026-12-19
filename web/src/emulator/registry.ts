/**
 * Addressable emulator identity (ticket #99; web/SPEC.md → Device emulator).
 *
 * Each emulator lives at `/emulator/<hwId>` and keeps an enumerable credential
 * record in `localStorage` keyed by that hardware id, so closing/reopening or
 * reloading the URL resumes the same Device and two ids can run as two Devices.
 * The storage value is a JSON map of records under {@link EMULATOR_RECORDS_KEY};
 * a record keeps `{ hwId, createdAt, token, deviceId, etag }`. Factory reset
 * clears the credential fields but leaves the record (and its `hwId`) in place.
 */

import type {
  BrowserDeviceStorage,
  BrowserDeviceStorageKeys,
} from '../browser-device/core';
import { EMULATOR_HW_ID_PREFIX, isEmulatorHwId } from '../device/kind';
import { randomId } from '../lib/random-id';

export { EMULATOR_HW_ID_PREFIX, isEmulatorHwId };
export { browserStorage } from '../lib/browser-storage';

/** The localStorage key holding the map of saved emulator records. */
export const EMULATOR_RECORDS_KEY = 'paperboy.emulators';

/** The credential field names the shared browser-device core reads and writes. */
export const EMULATOR_CREDENTIAL_KEYS: BrowserDeviceStorageKeys = {
  token: 'token',
  deviceId: 'deviceId',
  etag: 'etag',
};

/** Mints a fresh emulator hardware id for a new emulator. */
export function newEmulatorHwId(): string {
  return `${EMULATOR_HW_ID_PREFIX}${randomId()}`;
}

/** The dashboard emulator URL for a hardware id. */
export function emulatorPath(hwId: string): string {
  return `/emulator/${encodeURIComponent(hwId)}`;
}

/**
 * Whether `/emulator/<hwId>` opened in this browser has a saved record for the
 * id. A saved record (paired or tokenless after factory reset) starts polling or
 * pairing at once; an unstored id shows the recovery explainer and waits for
 * Pair again before making any request.
 */
export type EmulatorEntryState = 'stored' | 'unstored';

/** Resolves how the emulator page should enter for `hwId` in this browser. */
export function emulatorEntryState(
  storage: BrowserDeviceStorage,
  hwId: string,
): EmulatorEntryState {
  return createEmulatorRegistry(storage).get(hwId) === null
    ? 'unstored'
    : 'stored';
}

/** One saved emulator's record, as localStorage keeps it. */
export interface EmulatorRecord {
  readonly hwId: string;
  readonly createdAt: number;
  readonly token: string | null;
  readonly deviceId: string | null;
  readonly etag: string | null;
}

/** The saved emulator records in one browser profile. */
export interface EmulatorRegistry {
  /** Every saved record, oldest first. */
  list(): EmulatorRecord[];
  /** The record for `hwId`, or null when this browser has not saved it. */
  get(hwId: string): EmulatorRecord | null;
  /** Creates the record for `hwId` if missing, and returns it unchanged otherwise. */
  ensure(hwId: string): EmulatorRecord;
  /** The shared core's credential storage scoped to one record. */
  storageFor(hwId: string): BrowserDeviceStorage;
}

type CredentialField = 'token' | 'deviceId' | 'etag';

function credentialField(key: string): CredentialField | null {
  return key === 'token' || key === 'deviceId' || key === 'etag' ? key : null;
}

function emptyRecord(hwId: string, createdAt: number): EmulatorRecord {
  return { hwId, createdAt, token: null, deviceId: null, etag: null };
}

function recordFrom(value: unknown, hwId: string): EmulatorRecord | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  if (candidate.hwId !== hwId || !isEmulatorHwId(hwId)) {
    return null;
  }
  const createdAt = candidate.createdAt;
  if (typeof createdAt !== 'number' || !Number.isFinite(createdAt)) {
    return null;
  }
  const stringOrNull = (field: unknown): string | null =>
    typeof field === 'string' ? field : null;
  return {
    hwId,
    createdAt,
    token: stringOrNull(candidate.token),
    deviceId: stringOrNull(candidate.deviceId),
    etag: stringOrNull(candidate.etag),
  };
}

function readRecords(storage: BrowserDeviceStorage): Map<string, EmulatorRecord> {
  const records = new Map<string, EmulatorRecord>();
  const raw = storage.get(EMULATOR_RECORDS_KEY);
  if (raw === null) {
    return records;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return records;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return records;
  }
  for (const [hwId, value] of Object.entries(parsed)) {
    const record = recordFrom(value, hwId);
    if (record !== null) {
      records.set(hwId, record);
    }
  }
  return records;
}

function writeRecords(
  storage: BrowserDeviceStorage,
  records: ReadonlyMap<string, EmulatorRecord>,
): void {
  const value: Record<string, EmulatorRecord> = {};
  for (const [hwId, record] of records) {
    value[hwId] = record;
  }
  storage.set(EMULATOR_RECORDS_KEY, JSON.stringify(value));
}

function assertHwId(hwId: string): void {
  if (!isEmulatorHwId(hwId)) {
    throw new Error(`Invalid emulator hardware id: ${hwId}`);
  }
}

/** Opens the saved emulator record registry over `storage` (localStorage in the browser). */
export function createEmulatorRegistry(
  storage: BrowserDeviceStorage,
  now: () => number = () => Date.now(),
): EmulatorRegistry {
  return {
    list() {
      return [...readRecords(storage).values()].sort(
        (left, right) =>
          left.createdAt - right.createdAt || left.hwId.localeCompare(right.hwId),
      );
    },
    get(hwId) {
      return readRecords(storage).get(hwId) ?? null;
    },
    ensure(hwId) {
      assertHwId(hwId);
      const records = readRecords(storage);
      const existing = records.get(hwId);
      if (existing !== undefined) {
        return existing;
      }
      const record = emptyRecord(hwId, now());
      records.set(hwId, record);
      writeRecords(storage, records);
      return record;
    },
    storageFor(hwId) {
      assertHwId(hwId);
      return {
        get(key) {
          const field = credentialField(key);
          if (field === null) {
            return null;
          }
          return readRecords(storage).get(hwId)?.[field] ?? null;
        },
        set(key, value) {
          const field = credentialField(key);
          if (field === null) {
            return;
          }
          const records = readRecords(storage);
          const record = records.get(hwId) ?? emptyRecord(hwId, now());
          records.set(hwId, { ...record, [field]: value });
          writeRecords(storage, records);
        },
        remove(key) {
          const field = credentialField(key);
          if (field === null) {
            return;
          }
          const records = readRecords(storage);
          const record = records.get(hwId);
          if (record === undefined) {
            return;
          }
          records.set(hwId, { ...record, [field]: null });
          writeRecords(storage, records);
        },
      };
    },
  };
}
