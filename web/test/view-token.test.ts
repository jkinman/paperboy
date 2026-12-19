/**
 * A view's token storage (ticket #129, ADR 0013).
 *
 * The token comes from the `#k=` fragment and is remembered in localStorage
 * keyed by Device id, so a reload without the fragment still works. These are
 * pure helpers over an injected storage slice, tested without a browser.
 */

import { describe, expect, it } from 'vitest';

import type { BrowserStorageLike } from '../src/lib/browser-storage';
import {
  clearViewToken,
  parseViewToken,
  readViewToken,
  resolveViewToken,
  storedViewDeviceIds,
  viewTokenKey,
  writeViewToken,
} from '../src/display/view-token';

/** A tiny in-memory `localStorage` slice, enumerable like the browser's. */
function storage(): BrowserStorageLike & { readonly size: () => number } {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    size: () => values.size,
  };
}

describe('reading the token from the fragment', () => {
  it('reads `#k=<token>`, alone or among other parameters', () => {
    expect(parseViewToken('#k=abc-123_XYZ')).toBe('abc-123_XYZ');
    expect(parseViewToken('#other=1&k=tok')).toBe('tok');
    expect(parseViewToken('k=tok')).toBe('tok');
  });

  it('is null when the fragment has no non-empty token', () => {
    expect(parseViewToken('')).toBeNull();
    expect(parseViewToken('#')).toBeNull();
    expect(parseViewToken('#other=1')).toBeNull();
    expect(parseViewToken('#k=')).toBeNull();
  });
});

describe('resolving the token', () => {
  it('prefers the fragment and saves it for the Device', () => {
    const store = storage();

    const token = resolveViewToken({
      storage: store,
      deviceId: 'dev-1',
      fragment: '#k=from-fragment',
    });

    expect(token).toBe('from-fragment');
    expect(readViewToken(store, 'dev-1')).toBe('from-fragment');
  });

  it('falls back to what was saved, so a reload without the fragment works', () => {
    const store = storage();
    // A launch from the fragment saves it for later.
    resolveViewToken({ storage: store, deviceId: 'dev-1', fragment: '#k=launch' });

    // A later reload in the same browser, without the fragment, still works.
    expect(
      resolveViewToken({ storage: store, deviceId: 'dev-1', fragment: '' }),
    ).toBe('launch');
  });

  it('keys storage by Device id, so two views do not collide', () => {
    const store = storage();
    writeViewToken(store, 'dev-1', 'token-1');
    writeViewToken(store, 'dev-2', 'token-2');

    expect(readViewToken(store, 'dev-1')).toBe('token-1');
    expect(readViewToken(store, 'dev-2')).toBe('token-2');
    expect(viewTokenKey('dev-1')).not.toBe(viewTokenKey('dev-2'));

    clearViewToken(store, 'dev-1');
    expect(readViewToken(store, 'dev-1')).toBeNull();
    expect(readViewToken(store, 'dev-2')).toBe('token-2');
  });

  it('is null and silent when storage is unavailable', () => {
    expect(readViewToken(null, 'dev-1')).toBeNull();
    expect(() => writeViewToken(null, 'dev-1', 'x')).not.toThrow();
    expect(() => clearViewToken(null, 'dev-1')).not.toThrow();
    expect(
      resolveViewToken({ storage: null, deviceId: 'dev-1', fragment: '' }),
    ).toBeNull();
  });
});

describe('listing the stored view links', () => {
  it('returns every Device id this browser has a token for, ignoring other keys', () => {
    const store = storage();
    writeViewToken(store, 'dev-1', 'token-1');
    writeViewToken(store, 'dev-2', 'token-2');
    store.setItem('paperboy.display.einkFlash', '1');
    store.setItem('paperboy.emulators', '{}');

    expect(storedViewDeviceIds(store)).toEqual(['dev-1', 'dev-2']);
  });

  it('is empty for a fresh browser and after a token is cleared', () => {
    const store = storage();
    expect(storedViewDeviceIds(store)).toEqual([]);

    writeViewToken(store, 'dev-1', 'token-1');
    writeViewToken(store, 'dev-2', 'token-2');
    clearViewToken(store, 'dev-1');

    expect(storedViewDeviceIds(store)).toEqual(['dev-2']);
  });

  it('is empty and silent when storage is missing or cannot be enumerated', () => {
    expect(storedViewDeviceIds(null)).toEqual([]);

    const notEnumerable: BrowserStorageLike = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    };
    expect(storedViewDeviceIds(notEnumerable)).toEqual([]);

    const throwing: BrowserStorageLike = {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
      get length(): number {
        throw new Error('storage blocked');
      },
      key: () => {
        throw new Error('storage blocked');
      },
    };
    expect(storedViewDeviceIds(throwing)).toEqual([]);
  });
});
