/**
 * The shared single-active-tab guard (ticket #97, web/SPEC.md → Browser
 * display and Device emulator → one tab at a time).
 *
 * A browser Device must only be polled by one tab. Each tab joins the guard
 * for a scope — one per browser profile for `/display`, or one per emulator
 * hardware id for `/emulator/<hwId>` — and exactly one acquires the active
 * lease; the others wait and may take over. Releasing or closing the active
 * lease lets a waiting tab acquire it automatically.
 *
 * The browser transport keeps the lease in localStorage, readable
 * synchronously by a newly opened tab, and announces changes over a
 * BroadcastChannel, falling back to `storage` events where a channel is not
 * available. Tests inject an in-memory hub through the same transport seam.
 */

/** What this tab is doing in the scope. */
export type TabGuardStatus = 'idle' | 'active' | 'waiting' | 'passive';

/** The observable state of one tab's guard. */
export interface TabGuardState {
  readonly status: TabGuardStatus;
  /** The tab that holds the scope's lease, or null when it is free. */
  readonly holderId: string | null;
}

/**
 * How a tab reads and changes a scope's lease, and hears about other tabs'
 * changes. The browser implementation wires this to localStorage and a
 * BroadcastChannel; {@link createMemoryTabTransports} supplies it in tests.
 */
export interface TabLeaseTransport {
  /** The current lease holder, or null when no tab holds the lease. */
  read(): string | null;
  /** Claims the lease for `holderId`, or clears it with null. */
  write(holderId: string | null): void;
  /** Calls `listener` when another tab changes the lease; returns unsubscribe. */
  subscribe(listener: () => void): () => void;
  /** Releases this handle's resources. */
  close(): void;
}

export interface TabGuardOptions {
  /** Tabs with the same scope compete for one lease. */
  readonly scope: string;
  /** This tab's identity; generated when omitted. */
  readonly tabId?: string;
  /** The coordination transport; the browser's when omitted. */
  readonly transport?: TabLeaseTransport;
}

/** The slice of localStorage the browser lease uses. */
export interface TabLeaseStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The slice of BroadcastChannel the browser lease uses. */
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

/** Constructs a BroadcastChannel; the browser's, or a test's stand-in. */
export type BroadcastChannelFactory = new (
  name: string,
) => TabBroadcastChannel;

/** The browser APIs the tab transport reads; injectable for tests. */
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

/** One tab's participation in a scope's single-active-tab guard. */
export interface TabGuard {
  readonly scope: string;
  readonly tabId: string;
  /** Joins the scope, becoming active when the lease is free, else waiting. */
  acquire(): void;
  /** Takes the lease from its current holder, who becomes passive. */
  takeover(): void;
  /** Gives up the lease or stops waiting; a waiting tab then activates. */
  release(): void;
  /** Releases the lease if held and frees transport resources. */
  close(): void;
  getState(): TabGuardState;
  /** Calls `listener` on every state change; returns an unsubscribe. */
  subscribe(listener: (state: TabGuardState) => void): () => void;
}

/** One tab's connection to an in-memory, per-scope lease hub. */
export interface MemoryTabTransports {
  connect(scope: string): TabLeaseTransport;
}

interface ScopeLease {
  holderId: string | null;
  readonly listeners: Set<() => void>;
}

/**
 * An in-memory stand-in for browser tab coordination. All transports
 * connected to the same scope share one lease; independent scopes are
 * independent.
 */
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

/** The storage key a scope's lease lives under in localStorage. */
const LEASE_KEY_PREFIX = 'paperboy.tab.lease.';
/** The BroadcastChannel name a scope's changes are announced on. */
const CHANNEL_NAME_PREFIX = 'paperboy.tab.';

let fallbackTransports: MemoryTabTransports | null = null;

function fallbackTransport(scope: string): TabLeaseTransport {
  fallbackTransports ??= createMemoryTabTransports();
  return fallbackTransports.connect(scope);
}

/** The browser's real storage, channel and window events, when available. */
function browserEnvironment(): BrowserTabEnvironment {
  if (typeof window === 'undefined') {
    return { storage: null, BroadcastChannel: null };
  }
  let storage: TabLeaseStorage | null = null;
  try {
    const candidate = window.localStorage;
    const probe = `${LEASE_KEY_PREFIX}__probe__`;
    candidate.setItem(probe, '1');
    candidate.removeItem(probe);
    storage = candidate;
  } catch {
    storage = null;
  }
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

/**
 * The browser transport for one scope. The lease lives in localStorage, so a
 * newly opened tab reads the current holder synchronously. Changes are
 * announced over a BroadcastChannel; where that is unavailable, the tab
 * listens for `storage` events instead.
 */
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
        // Storage refused; keep the last known holder.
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

  // Without a channel, the storage event announces another tab's write.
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
          // The channel still announces the change.
        }
      }
      if (channel !== null) {
        try {
          channel.postMessage({ type: 'lease', holderId });
        } catch {
          // A closed or broken channel must not break the guard.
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
          // Already closed.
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

/** A random per-tab id, when the caller does not supply one. */
function randomTabId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `tab-${Math.random().toString(36).slice(2, 12)}`
  );
}

/** Creates one tab's guard for a scope. */
export function createTabGuard(options: TabGuardOptions): TabGuard {
  const scope = options.scope;
  const tabId = options.tabId ?? randomTabId();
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
      // Not participating yet (or released): keep the snapshot fresh without
      // waking a listener that is not waiting on this scope.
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
    // The lease just became free and this tab is waiting: take it.
    claim();
  }

  transport.subscribe(reconcile);

  // Closing a browser tab should release the lease for a waiting tab too.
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
