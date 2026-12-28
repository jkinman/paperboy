import type { BrowserStorageLike } from '../lib/browser-storage';

const VIEW_TOKEN_KEY_PREFIX = 'paperboy.view.token.';
const VIEW_NAME_KEY_PREFIX = 'paperboy.view.name.';

export function viewTokenKey(deviceId: string): string {
  return `${VIEW_TOKEN_KEY_PREFIX}${deviceId}`;
}

export function viewNameKey(deviceId: string): string {
  return `${VIEW_NAME_KEY_PREFIX}${deviceId}`;
}

export function parseViewToken(fragment: string): string | null {
  const raw = fragment.startsWith('#') ? fragment.slice(1) : fragment;
  const token = new URLSearchParams(raw).get('k');
  return token === null || token === '' ? null : token;
}

export function parseViewName(fragment: string): string | null {
  const raw = fragment.startsWith('#') ? fragment.slice(1) : fragment;
  const name = new URLSearchParams(raw).get('n');
  return name === null || name === '' ? null : name;
}

export interface StoredViewLink {
  readonly deviceId: string;
  readonly name: string | null;
}

export function storedViewDeviceIds(
  storage: BrowserStorageLike | null,
): readonly string[] {
  if (storage === null || typeof storage.key !== 'function') {
    return [];
  }
  try {
    const ids: string[] = [];
    const count = storage.length ?? 0;
    for (let index = 0; index < count; index += 1) {
      const key = storage.key(index);
      if (key !== null && key.startsWith(VIEW_TOKEN_KEY_PREFIX)) {
        ids.push(key.slice(VIEW_TOKEN_KEY_PREFIX.length));
      }
    }
    return ids;
  } catch {
    return [];
  }
}

export function storedViewLinks(
  storage: BrowserStorageLike | null,
): readonly StoredViewLink[] {
  return storedViewDeviceIds(storage).map((deviceId) => ({
    deviceId,
    name: readViewName(storage, deviceId),
  }));
}

export function readViewToken(
  storage: BrowserStorageLike | null,
  deviceId: string,
): string | null {
  if (storage === null) {
    return null;
  }
  try {
    return storage.getItem(viewTokenKey(deviceId));
  } catch {
    return null;
  }
}

export function writeViewToken(
  storage: BrowserStorageLike | null,
  deviceId: string,
  token: string,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(viewTokenKey(deviceId), token);
  } catch {
  }
}

export function readViewName(
  storage: BrowserStorageLike | null,
  deviceId: string,
): string | null {
  if (storage === null) {
    return null;
  }
  try {
    return storage.getItem(viewNameKey(deviceId));
  } catch {
    return null;
  }
}

export function writeViewName(
  storage: BrowserStorageLike | null,
  deviceId: string,
  name: string,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.setItem(viewNameKey(deviceId), name);
  } catch {
  }
}

export function clearViewToken(
  storage: BrowserStorageLike | null,
  deviceId: string,
): void {
  if (storage === null) {
    return;
  }
  try {
    storage.removeItem(viewTokenKey(deviceId));
    storage.removeItem(viewNameKey(deviceId));
  } catch {
  }
}

export function resolveViewToken(options: {
  readonly storage: BrowserStorageLike | null;
  readonly deviceId: string;
  readonly fragment: string;
}): string | null {
  const fromFragment = parseViewToken(options.fragment);
  if (fromFragment !== null) {
    writeViewToken(options.storage, options.deviceId, fromFragment);
    const name = parseViewName(options.fragment);
    if (name !== null) {
      writeViewName(options.storage, options.deviceId, name);
    }
    return fromFragment;
  }
  return readViewToken(options.storage, options.deviceId);
}

export function resolveViewName(options: {
  readonly storage: BrowserStorageLike | null;
  readonly deviceId: string;
  readonly fragment: string;
}): string | null {
  const fromFragment = parseViewName(options.fragment);
  if (fromFragment !== null) {
    writeViewName(options.storage, options.deviceId, fromFragment);
    return fromFragment;
  }
  return readViewName(options.storage, options.deviceId);
}
