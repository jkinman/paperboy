/**
 * The shared single-active-tab guard (ticket #97, web/SPEC.md → Browser
 * display and Device emulator → one tab at a time).
 *
 * The seam is the guard's small public interface: tabs acquire, wait, take
 * over and release a named scope's lease. Tests drive several in-memory tabs
 * through that interface and observe only their state and notifications —
 * never the transport's messages or storage keys.
 */

import { describe, expect, it } from 'vitest';

import {
  createBrowserTabTransport,
  createMemoryTabTransports,
  createTabGuard,
  type BrowserTabEnvironment,
  type MemoryTabTransports,
  type TabGuard,
  type TabLeaseStorage,
} from '../src/lib/tab-guard';

function openTab(
  tabs: MemoryTabTransports,
  scope: string,
  tabId: string,
): TabGuard {
  return createTabGuard({
    scope,
    tabId,
    transport: tabs.connect(scope),
  });
}

describe('the single-active-tab guard', () => {
  it('starts idle and grants the lease to the first tab that acquires', () => {
    const tabs = createMemoryTabTransports();
    const first = openTab(tabs, 'display', 'tab-a');

    expect(first.getState()).toEqual({ status: 'idle', holderId: null });

    first.acquire();

    expect(first.getState()).toEqual({ status: 'active', holderId: 'tab-a' });
  });

  it('makes a second tab wait while another holds the lease', () => {
    const tabs = createMemoryTabTransports();
    const first = openTab(tabs, 'display', 'tab-a');
    const second = openTab(tabs, 'display', 'tab-b');

    first.acquire();
    second.acquire();

    expect(first.getState()).toEqual({ status: 'active', holderId: 'tab-a' });
    expect(second.getState()).toEqual({ status: 'waiting', holderId: 'tab-a' });
  });

  it('lets a waiting tab take over, pausing the old holder and telling it so', () => {
    const tabs = createMemoryTabTransports();
    const first = openTab(tabs, 'display', 'tab-a');
    const second = openTab(tabs, 'display', 'tab-b');
    const oldHolderStates: string[] = [];
    first.subscribe((state) => {
      oldHolderStates.push(state.status);
    });

    first.acquire();
    second.acquire();
    second.takeover();

    expect(second.getState()).toEqual({ status: 'active', holderId: 'tab-b' });
    expect(first.getState()).toEqual({ status: 'passive', holderId: 'tab-b' });
    expect(oldHolderStates).toContain('passive');
  });

  it('automatically activates a waiting tab when the holder releases', () => {
    const tabs = createMemoryTabTransports();
    const first = openTab(tabs, 'display', 'tab-a');
    const second = openTab(tabs, 'display', 'tab-b');
    const notifications: string[] = [];
    second.subscribe((state) => {
      notifications.push(state.status);
    });

    first.acquire();
    second.acquire();
    first.release();

    expect(second.getState()).toEqual({ status: 'active', holderId: 'tab-b' });
    expect(second.getState().status).toBe('active');
    expect(notifications).toEqual(['waiting', 'active']);
    expect(first.getState()).toEqual({ status: 'idle', holderId: 'tab-b' });
  });

  it('automatically activates a waiting tab when the holder closes', () => {
    const tabs = createMemoryTabTransports();
    const first = openTab(tabs, 'display', 'tab-a');
    const second = openTab(tabs, 'display', 'tab-b');

    first.acquire();
    second.acquire();
    first.close();

    expect(second.getState()).toEqual({ status: 'active', holderId: 'tab-b' });
  });

  it('keeps a released tab from automatically taking the lease back', () => {
    const tabs = createMemoryTabTransports();
    const first = openTab(tabs, 'display', 'tab-a');
    const second = openTab(tabs, 'display', 'tab-b');

    first.acquire();
    second.acquire();
    second.release();
    first.release();

    expect(first.getState().status).toBe('idle');
    expect(second.getState().status).toBe('idle');
  });

  it('activates the paused old holder automatically when the new holder releases', () => {
    const tabs = createMemoryTabTransports();
    const first = openTab(tabs, 'display', 'tab-a');
    const second = openTab(tabs, 'display', 'tab-b');

    first.acquire();
    second.acquire();
    second.takeover();
    expect(first.getState().status).toBe('passive');

    second.release();

    expect(first.getState()).toEqual({ status: 'active', holderId: 'tab-a' });
  });

  it('keeps scopes independent so different tabs hold different Devices at once', () => {
    const tabs = createMemoryTabTransports();
    const display = openTab(tabs, 'display', 'display-tab');
    const displaySecond = openTab(tabs, 'display', 'display-tab-2');
    const emulator = openTab(tabs, 'emulator/emu-1', 'emulator-tab');
    const otherEmulator = openTab(tabs, 'emulator/emu-2', 'other-emulator-tab');

    display.acquire();
    displaySecond.acquire();
    emulator.acquire();
    otherEmulator.acquire();

    expect(display.getState()).toEqual({
      status: 'active',
      holderId: 'display-tab',
    });
    expect(displaySecond.getState()).toEqual({
      status: 'waiting',
      holderId: 'display-tab',
    });
    expect(emulator.getState()).toEqual({
      status: 'active',
      holderId: 'emulator-tab',
    });
    expect(otherEmulator.getState()).toEqual({
      status: 'active',
      holderId: 'other-emulator-tab',
    });

    emulator.takeover();
    expect(display.getState().status).toBe('active');
    expect(otherEmulator.getState().status).toBe('active');
  });
});

type StorageListener = (event: StorageEvent) => void;

/** A browser's localStorage shared by several fake tabs, plus storage events. */
function fakeBrowserStorage() {
  const values = new Map<string, string>();
  const windows = new Map<string, Set<StorageListener>>();

  function listenersFor(tab: string): Set<StorageListener> {
    let listeners = windows.get(tab);
    if (listeners === undefined) {
      listeners = new Set();
      windows.set(tab, listeners);
    }
    return listeners;
  }

  function notifyOthers(
    writer: string,
    key: string | null,
    newValue: string | null,
  ): void {
    for (const [tab, listeners] of windows) {
      if (tab === writer) {
        continue;
      }
      for (const listener of [...listeners]) {
        listener({ key, newValue } as StorageEvent);
      }
    }
  }

  function storageFor(tab: string): TabLeaseStorage {
    return {
      getItem: (key) => values.get(key) ?? null,
      setItem(key, value) {
        values.set(key, value);
        notifyOthers(tab, key, value);
      },
      removeItem(key) {
        values.delete(key);
        notifyOthers(tab, key, null);
      },
    };
  }

  return { storageFor, listenersFor };
}

/** A BroadcastChannel stand-in: channel names isolate their own messages. */
function fakeBroadcastChannels() {
  const open = new Set<FakeBroadcastChannel>();

  class FakeBroadcastChannel {
    readonly name: string;
    readonly listeners = new Set<(event: MessageEvent) => void>();
    closed = false;

    constructor(name: string) {
      this.name = name;
      open.add(this);
    }

    postMessage(message: unknown): void {
      for (const other of [...open]) {
        if (other === this || other.closed || other.name !== this.name) {
          continue;
        }
        for (const listener of [...other.listeners]) {
          listener({ data: message } as MessageEvent);
        }
      }
    }

    addEventListener(
      type: 'message',
      listener: (event: MessageEvent) => void,
    ): void {
      if (type === 'message') {
        this.listeners.add(listener);
      }
    }

    removeEventListener(
      type: 'message',
      listener: (event: MessageEvent) => void,
    ): void {
      if (type === 'message') {
        this.listeners.delete(listener);
      }
    }

    close(): void {
      this.closed = true;
      open.delete(this);
    }
  }

  return {
    factory: FakeBroadcastChannel as unknown as BrowserTabEnvironment['BroadcastChannel'],
    openCount: () => open.size,
  };
}

describe('the browser tab transport', () => {
  it('coordinates tabs over BroadcastChannel when it is available', () => {
    const storage = fakeBrowserStorage();
    const channels = fakeBroadcastChannels();
    const scope = 'display';
    const open = (tabId: string) =>
      createTabGuard({
        scope,
        tabId,
        transport: createBrowserTabTransport(scope, {
          storage: storage.storageFor(tabId),
          BroadcastChannel: channels.factory,
        }),
      });

    const first = open('tab-a');
    const second = open('tab-b');
    first.acquire();
    second.acquire();
    expect(second.getState()).toEqual({ status: 'waiting', holderId: 'tab-a' });

    second.takeover();
    expect(second.getState()).toEqual({ status: 'active', holderId: 'tab-b' });
    expect(first.getState()).toEqual({ status: 'passive', holderId: 'tab-b' });

    second.release();
    expect(first.getState()).toEqual({ status: 'active', holderId: 'tab-a' });
  });

  it('falls back to a localStorage lease with storage events', () => {
    const storage = fakeBrowserStorage();
    const scope = 'emulator/emu-1';
    const open = (tabId: string) => {
      const listeners = storage.listenersFor(tabId);
      return createTabGuard({
        scope,
        tabId,
        transport: createBrowserTabTransport(scope, {
          storage: storage.storageFor(tabId),
          BroadcastChannel: null,
          addEventListener: (type, listener) => {
            if (type === 'storage') {
              listeners.add(listener);
            }
          },
          removeEventListener: (type, listener) => {
            if (type === 'storage') {
              listeners.delete(listener);
            }
          },
        }),
      });
    };

    const first = open('tab-a');
    const second = open('tab-b');
    first.acquire();
    second.acquire();
    expect(second.getState()).toEqual({ status: 'waiting', holderId: 'tab-a' });

    first.release();
    expect(second.getState()).toEqual({ status: 'active', holderId: 'tab-b' });
    expect(first.getState()).toEqual({ status: 'idle', holderId: 'tab-b' });
  });

  it('keeps browser scopes independent across storage keys and channels', () => {
    const storage = fakeBrowserStorage();
    const channels = fakeBroadcastChannels();
    const open = (scope: string, tabId: string) =>
      createTabGuard({
        scope,
        tabId,
        transport: createBrowserTabTransport(scope, {
          storage: storage.storageFor(tabId),
          BroadcastChannel: channels.factory,
        }),
      });

    const display = open('display', 'display-tab');
    const displayWait = open('display', 'display-tab-2');
    const emulator = open('emulator/emu-1', 'emulator-tab');

    display.acquire();
    displayWait.acquire();
    emulator.acquire();

    expect(display.getState().status).toBe('active');
    expect(displayWait.getState().status).toBe('waiting');
    expect(emulator.getState().status).toBe('active');
  });
});
