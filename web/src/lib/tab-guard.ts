import { safeBrowserStorage } from './browser-storage';
import { randomId } from './random-id';

export type TabGuardStatus = 'idle' | 'active' | 'waiting' | 'passive';

export interface TabGuardState {
  readonly status: TabGuardStatus;
  readonly holderId: string | null;
}

export interface TabLeaseTransport {
  read(): string | null;
  write(holderId: string | null): void;
  subscribe(listener: () => void): () => void;
  close(): void;
}

export interface TabGuardOptions {
  readonly scope: string;
  readonly tabId?: string;
  readonly transport?: TabLeaseTransport;
}

export interface TabLeaseStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface TabBroadcastChannel {
  postMessage(message: unknown): void;
  close(): void;
  addEventListener(
    type: 'message',
    listener: (event: MessageEvent) => void,
  ): void;
  removeEventListener(
    type: 'message',
    listener: (event: MessageEvent) => void,
  ): void;
}

export type BroadcastChannelFactory = new (
  name: string,
) => TabBroadcastChannel;

export interface BrowserTabEnvironment {
  readonly storage?: TabLeaseStorage | null;
  readonly BroadcastChannel?: BroadcastChannelFactory | null;
  readonly addEventListener?: (
    type: 'storage',
    listener: (event: StorageEvent) => void,
  ) => void;
  readonly removeEventListener?: (
    type: 'storage',
    listener: (event: StorageEvent) => void,
  ) => void;
}

export interface TabGuard {
  readonly scope: string;
  readonly tabId: string;
  acquire(): void;
  takeover(): void;
  release(): void;
  close(): void;
  getState(): TabGuardState;
  subscribe(listener: (state: TabGuardState) => void): () => void;
}

export interface MemoryTabTransports {
  connect(scope: string): TabLeaseTransport;
}

interface ScopeLease {
  holderId: string | null;
  readonly listeners: Set<() => void>;
}

export function createMemoryTabTransports(): MemoryTabTransports {
  const scopes = new Map<string, ScopeLease>();
  return {
    connect(scope) {
      let lease = scopes.get(scope);
      if (lease === undefined) {
        lease = { holderId: null, listeners: new Set() };
        scopes.set(scope, lease);
      }
      const scopeLease = lease;
      const subscribed = new Set<() => void>();
      let closed = false;

      const notify = (): void => {
        for (const listener of [...subscribed]) {
          listener();
        }
      };

      return {
        read: () => scopeLease.holderId,
        write(holderId) {
          if (closed || scopeLease.holderId === holderId) {
            return;
          }
          scopeLease.holderId = holderId;
          for (const other of [...scopeLease.listeners]) {
            if (other !== notify) {
              other();
            }
          }
        },
        subscribe(listener) {
          if (closed) {
            return () => {};
          }
          subscribed.add(listener);
          if (subscribed.size === 1) {
            scopeLease.listeners.add(notify);
          }
          return () => {
            subscribed.delete(listener);
            if (subscribed.size === 0) {
              scopeLease.listeners.delete(notify);
            }
          };
        },
        close() {
          if (closed) {
            return;
          }
          closed = true;
          subscribed.clear();
          scopeLease.listeners.delete(notify);
        },
      };
    },
  };
}

const LEASE_KEY_PREFIX = 'paperboy.tab.lease.';
const CHANNEL_NAME_PREFIX = 'paperboy.tab.';

let fallbackTransports: MemoryTabTransports | null = null;

function fallbackTransport(scope: string): TabLeaseTransport {
  fallbackTransports ??= createMemoryTabTransports();
  return fallbackTransports.connect(scope);
}

function browserEnvironment(): BrowserTabEnvironment {
  if (typeof window === 'undefined') {
    return { storage: null, BroadcastChannel: null };
  }
  const storage = safeBrowserStorage();
  const channel =
    typeof globalThis.BroadcastChannel === 'function'
      ? (globalThis.BroadcastChannel as unknown as BroadcastChannelFactory)
      : null;
  return {
    storage,
    BroadcastChannel: channel,
    addEventListener: (type, listener) => {
      window.addEventListener(type, listener);
    },
    removeEventListener: (type, listener) => {
      window.removeEventListener(type, listener);
    },
  };
}

export function createBrowserTabTransport(
  scope: string,
  environment?: BrowserTabEnvironment,
): TabLeaseTransport {
  const env = environment ?? browserEnvironment();
  const storage = env.storage ?? null;
  if (storage === null && env.BroadcastChannel == null) {
    return fallbackTransport(scope);
  }

  const key = `${LEASE_KEY_PREFIX}${scope}`;
  const channelName = `${CHANNEL_NAME_PREFIX}${scope}`;
  let closed = false;
  let cached: string | null = readStored(storage, key);
  const subscribers = new Set<() => void>();
  let channel: TabBroadcastChannel | null = null;
  let storageListener: ((event: StorageEvent) => void) | null = null;

  function notify(): void {
    if (closed) {
      return;
    }
    for (const listener of [...subscribers]) {
      listener();
    }
  }

  function read(): string | null {
    if (storage !== null) {
      try {
        const value = storage.getItem(key);
        cached = value === null || value === '' ? null : value;
        return cached;
      } catch {
      }
    }
    return cached;
  }

  function applyRemote(next: string | null): void {
    if (closed) {
      return;
    }
    const previous = cached;
    if (storage !== null) {
      try {
        const value = storage.getItem(key);
        cached = value === null || value === '' ? null : value;
      } catch {
        cached = next;
      }
    } else {
      cached = next;
    }
    if (cached !== previous) {
      notify();
    }
  }

  if (env.BroadcastChannel != null) {
    try {
      channel = new env.BroadcastChannel(channelName);
      channel.addEventListener('message', (event) => {
        const data = event.data as
          | { type?: unknown; holderId?: unknown }
          | null;
        if (
          data === null ||
          typeof data !== 'object' ||
          data.type !== 'lease'
        ) {
          return;
        }
        const holderId =
          typeof data.holderId === 'string' || data.holderId === null
            ? data.holderId
            : undefined;
        if (holderId !== undefined) {
          applyRemote(holderId);
        }
      });
    } catch {
      channel = null;
    }
  }

  if (channel === null && typeof env.addEventListener === 'function') {
    storageListener = (event) => {
      if (closed) {
        return;
      }
      if (event.key !== null && event.key !== key) {
        return;
      }
      applyRemote(event.newValue ?? null);
    };
    env.addEventListener('storage', storageListener);
  }

  return {
    read,
    write(holderId) {
      if (closed) {
        return;
      }
      cached = holderId;
      if (storage !== null) {
        try {
          if (holderId === null) {
            storage.removeItem(key);
          } else {
            storage.setItem(key, holderId);
          }
        } catch {
        }
      }
      if (channel !== null) {
        try {
          channel.postMessage({ type: 'lease', holderId });
        } catch {
        }
      }
    },
    subscribe(listener) {
      if (closed) {
        return () => {};
      }
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
    close() {
      if (closed) {
        return;
      }
      closed = true;
      subscribers.clear();
      if (channel !== null) {
        try {
          channel.close();
        } catch {
        }
        channel = null;
      }
      if (storageListener !== null) {
        env.removeEventListener?.('storage', storageListener);
        storageListener = null;
      }
    },
  };
}

function readStored(
  storage: TabLeaseStorage | null,
  key: string,
): string | null {
  if (storage === null) {
    return null;
  }
  try {
    const value = storage.getItem(key);
    return value === null || value === '' ? null : value;
  } catch {
    return null;
  }
}

function defaultTransport(scope: string): TabLeaseTransport {
  return typeof window === 'undefined'
    ? fallbackTransport(scope)
    : createBrowserTabTransport(scope);
}

export function createTabGuard(options: TabGuardOptions): TabGuard {
  const scope = options.scope;
  const tabId = options.tabId ?? `tab-${randomId()}`;
  const transport = options.transport ?? defaultTransport(scope);

  let status: TabGuardStatus = 'idle';
  let holderId: string | null = transport.read();
  let joined = false;
  let closed = false;
  const listeners = new Set<(state: TabGuardState) => void>();

  function snapshot(): TabGuardState {
    return { status, holderId };
  }

  function publish(
    nextStatus: TabGuardStatus,
    nextHolderId: string | null,
  ): void {
    if (nextStatus === status && nextHolderId === holderId) {
      return;
    }
    status = nextStatus;
    holderId = nextHolderId;
    const next = snapshot();
    for (const listener of [...listeners]) {
      listener(next);
    }
  }

  function claim(): void {
    joined = true;
    transport.write(tabId);
    publish('active', tabId);
  }

  function reconcile(): void {
    if (closed) {
      return;
    }
    const holder = transport.read();
    if (!joined) {
      holderId = holder;
      return;
    }
    if (holder === tabId) {
      publish('active', tabId);
      return;
    }
    if (holder !== null) {
      publish(status === 'active' ? 'passive' : status, holder);
      return;
    }
    claim();
  }

  transport.subscribe(reconcile);

  const windowObject = typeof window === 'undefined' ? null : window;
  const listenForPageHide =
    windowObject !== null &&
    typeof windowObject.addEventListener === 'function';
  const onPageHide = (): void => {
    if (!closed && joined) {
      release();
    }
  };
  if (listenForPageHide) {
    windowObject.addEventListener('pagehide', onPageHide);
  }

  function acquire(): void {
    if (closed) {
      return;
    }
    joined = true;
    const holder = transport.read();
    if (holder === null || holder === tabId) {
      claim();
    } else {
      publish('waiting', holder);
    }
  }

  function takeover(): void {
    if (closed) {
      return;
    }
    claim();
  }

  function release(): void {
    if (closed) {
      return;
    }
    const held = transport.read() === tabId;
    joined = false;
    if (held) {
      transport.write(null);
    }
    publish('idle', transport.read());
  }

  function close(): void {
    if (closed) {
      return;
    }
    release();
    closed = true;
    if (listenForPageHide) {
      windowObject.removeEventListener('pagehide', onPageHide);
    }
    listeners.clear();
    transport.close();
  }

  return {
    scope,
    tabId,
    acquire,
    takeover,
    release,
    close,
    getState: snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
