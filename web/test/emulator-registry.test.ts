/**
 * Addressable emulator identity (ticket #99; web/SPEC.md → Device emulator).
 *
 * An emulator is addressed by an `emu-…` hardware id in its URL and keeps its
 * credential record in localStorage keyed by that id. The registry is the pure
 * seam over that storage: id shape, record creation and enumeration, per-id
 * credential storage, and the in-memory fallback when localStorage is missing
 * or blocked.
 */

import { describe, expect, it } from 'vitest';

import { memoryStorage } from '../src/browser-device/core';
import {
  EMULATOR_CREDENTIAL_KEYS,
  EMULATOR_RECORDS_KEY,
  browserStorage,
  createEmulatorRegistry,
  emulatorPath,
  isEmulatorHwId,
  newEmulatorHwId,
} from '../src/emulator/registry';

/** A stand-in for `window.localStorage`: one shared bag held by keys. */
function fakeLocalStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

describe('emulator hardware ids and paths', () => {
  it('accepts only emu-… ids and builds their /emulator/<hwId> path', () => {
    expect(isEmulatorHwId('emu-abc123')).toBe(true);
    expect(isEmulatorHwId('emu-1b4e28ba-2fa1-11d2-883f-0016d3cca427')).toBe(
      true,
    );
    expect(isEmulatorHwId('emu-')).toBe(false);
    expect(isEmulatorHwId('display-abc123')).toBe(false);
    expect(isEmulatorHwId('abc123')).toBe(false);
    expect(isEmulatorHwId('emu-abc/def')).toBe(false);
    expect(isEmulatorHwId('emu-abc def')).toBe(false);
    expect(isEmulatorHwId('')).toBe(false);
    expect(isEmulatorHwId(`emu-${'a'.repeat(65)}`)).toBe(false);

    expect(emulatorPath('emu-abc123')).toBe('/emulator/emu-abc123');
  });

  it('mints fresh emu-… ids that are valid and distinct', () => {
    const first = newEmulatorHwId();
    const second = newEmulatorHwId();

    expect(isEmulatorHwId(first)).toBe(true);
    expect(isEmulatorHwId(second)).toBe(true);
    expect(first).not.toBe(second);
  });
});

describe('emulator record registry', () => {
  it('stores enumerable records keyed by hwId in shared browser storage', () => {
    const storage = memoryStorage();
    const registry = createEmulatorRegistry(storage, () => 1_000);

    expect(registry.list()).toEqual([]);
    const alpha = registry.ensure('emu-alpha');
    const beta = registry.ensure('emu-beta');

    expect(alpha).toEqual({
      hwId: 'emu-alpha',
      createdAt: 1_000,
      token: null,
      deviceId: null,
      etag: null,
    });
    expect(beta.hwId).toBe('emu-beta');

    // A fresh registry over the same storage sees the same records by id.
    const reopened = createEmulatorRegistry(storage, () => 2_000);
    expect(reopened.get('emu-alpha')).toEqual(alpha);
    expect(reopened.get('emu-beta')).toEqual(beta);
    expect(reopened.get('emu-missing')).toBeNull();
    // A second ensure keeps the original record and its createdAt.
    expect(registry.ensure('emu-alpha')).toEqual(alpha);
    expect(registry.list().map((record) => record.hwId)).toEqual([
      'emu-alpha',
      'emu-beta',
    ]);

    // The persisted value is a map keyed by hwId.
    const raw = storage.get(EMULATOR_RECORDS_KEY);
    expect(raw).not.toBeNull();
    expect(Object.keys(JSON.parse(raw!) as object)).toEqual([
      'emu-alpha',
      'emu-beta',
    ]);
  });

  it('rejects invalid ids and ignores corrupt storage', () => {
    const storage = memoryStorage();
    const registry = createEmulatorRegistry(storage);

    expect(() => registry.ensure('display-abc')).toThrow();
    expect(() => registry.ensure('emu-')).toThrow();

    storage.set(EMULATOR_RECORDS_KEY, 'not json');
    expect(registry.list()).toEqual([]);
    expect(registry.get('emu-abc')).toBeNull();
  });

  it('keeps each id’s credentials in its own record and can wipe one credential set', () => {
    const storage = memoryStorage();
    const registry = createEmulatorRegistry(storage, () => 1_000);
    registry.ensure('emu-alpha');
    registry.ensure('emu-beta');
    const alpha = registry.storageFor('emu-alpha');
    const beta = registry.storageFor('emu-beta');

    alpha.set(EMULATOR_CREDENTIAL_KEYS.token, 'token-alpha');
    alpha.set(EMULATOR_CREDENTIAL_KEYS.deviceId, 'device-alpha');
    alpha.set(EMULATOR_CREDENTIAL_KEYS.etag, '"etag-alpha"');
    beta.set(EMULATOR_CREDENTIAL_KEYS.token, 'token-beta');

    expect(registry.get('emu-alpha')).toMatchObject({
      token: 'token-alpha',
      deviceId: 'device-alpha',
      etag: '"etag-alpha"',
    });
    expect(registry.get('emu-beta')).toMatchObject({
      token: 'token-beta',
      deviceId: null,
      etag: null,
    });

    // Factory reset removes the credentials but keeps the record and its id.
    alpha.remove(EMULATOR_CREDENTIAL_KEYS.token);
    alpha.remove(EMULATOR_CREDENTIAL_KEYS.deviceId);
    alpha.remove(EMULATOR_CREDENTIAL_KEYS.etag);

    expect(registry.get('emu-alpha')).toEqual({
      hwId: 'emu-alpha',
      createdAt: 1_000,
      token: null,
      deviceId: null,
      etag: null,
    });
    expect(registry.get('emu-beta')?.token).toBe('token-beta');
    expect(registry.list().map((record) => record.hwId)).toEqual([
      'emu-alpha',
      'emu-beta',
    ]);
  });
});

describe('emulator browser storage', () => {
  it('uses localStorage when available', () => {
    const local = fakeLocalStorage();
    const storage = browserStorage(() => local);

    const registry = createEmulatorRegistry(storage);
    registry.ensure('emu-alpha');

    expect(local.values.has(EMULATOR_RECORDS_KEY)).toBe(true);
    expect(createEmulatorRegistry(storage).get('emu-alpha')?.hwId).toBe(
      'emu-alpha',
    );
  });

  it('falls back to working memory storage when localStorage is missing or blocked', () => {
    const missing = browserStorage(() => null);
    const missingRegistry = createEmulatorRegistry(missing);
    missingRegistry.ensure('emu-alpha');
    expect(createEmulatorRegistry(missing).list().map((r) => r.hwId)).toEqual([
      'emu-alpha',
    ]);

    const blocked = browserStorage(() => ({
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('storage blocked');
      },
      removeItem: () => {
        throw new Error('storage blocked');
      },
    }));
    const blockedRegistry = createEmulatorRegistry(blocked);
    blockedRegistry.ensure('emu-beta');
    blockedRegistry.storageFor('emu-beta').set(EMULATOR_CREDENTIAL_KEYS.token, 't');
    expect(blockedRegistry.get('emu-beta')).toMatchObject({
      hwId: 'emu-beta',
      token: 't',
    });
  });

  it('works in the server’s node environment where window does not exist', () => {
    const storage = browserStorage();
    const registry = createEmulatorRegistry(storage);
    registry.ensure('emu-node');
    expect(registry.get('emu-node')?.hwId).toBe('emu-node');
  });
});
