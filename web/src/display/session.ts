/**
 * The browser display's tab-coordinated session (ticket #105, web/SPEC.md →
 * Browser display → one active tab per browser profile).
 *
 * It wraps the profile's Device ({@link createBrowserDisplay}) with the shared
 * single-active-tab guard scope for `/display`. Only the tab holding the lease
 * runs the Device: it starts polling when it becomes active, stops when another
 * tab takes over, and starts again automatically if the lease comes back.
 * Waiting and passive tabs keep the Device stopped, so they never poll or
 * accept keys.
 */

import type { BrowserDeviceState } from '../browser-device/core';
import {
  createTabGuard,
  type TabGuard,
  type TabGuardState,
  type TabGuardStatus,
  type TabLeaseTransport,
} from '../lib/tab-guard';
import {
  createBrowserDisplay,
  type BrowserDisplay,
  type DisplayFetch,
  type DisplayKey,
  type DisplayStorage,
  type DisplayTimers,
} from './device';

/** The tab guard scope shared by every `/display` tab in one browser profile. */
export const DISPLAY_TAB_SCOPE = 'display';

/** Everything the `/display` shell renders: the lease state and the Device. */
export interface DisplaySessionState {
  /** This tab's part in the single-active-tab guard. */
  readonly tabStatus: TabGuardStatus;
  /** The tab holding the profile's lease, or null when it is free. */
  readonly holderId: string | null;
  /** The Device state (meaningful while this tab is active). */
  readonly display: BrowserDeviceState;
}

export interface DisplaySessionOptions {
  /** The browser's `fetch`: the real one, or the in-process routes in a test. */
  readonly fetch: DisplayFetch;
  /** The browser profile's storage. */
  readonly storage: DisplayStorage;
  readonly timers?: DisplayTimers;
  /** A fixed hardware id, for a test that wants a known unit. */
  readonly hwId?: string;
  /** Overrides the firmware identity the display reports. */
  readonly fw?: string;
  /** Starts with the network already simulated as down. */
  readonly offline?: boolean;
  /** Runs the device's clock this many times faster than real time (default 1). */
  readonly speed?: number;
  /** This tab's guard identity; generated when omitted. */
  readonly tabId?: string;
  /** The tab-coordination transport; the browser's when omitted. */
  readonly transport?: TabLeaseTransport;
}

/** One `/display` tab's session: Device plus single-active-tab guard. */
export interface DisplaySession {
  /** Joins the guard and runs the Device if this tab becomes active. */
  start(): Promise<void>;
  /** Takes the lease from another tab, pausing it and running the Device here. */
  takeover(): Promise<void>;
  /** Stops the Device and releases the lease, letting a waiting tab activate. */
  stop(): void;
  /** Releases the lease and frees the guard's browser resources. */
  close(): void;
  /**
   * Resumes the Device at once (cancelling a pending wait and polling now);
   * ignored while this tab is not active.
   */
  wake(): Promise<void>;
  /** Presses a panel key; ignored while this tab is not active. */
  pressKey(key: DisplayKey): Promise<void>;
  /** Factory-resets the Device; ignored while this tab is not active. */
  factoryReset(): Promise<void>;
  getState(): DisplaySessionState;
  getServerSnapshot(): DisplaySessionState;
  subscribe(listener: (state: DisplaySessionState) => void): () => void;
}

export function createDisplaySession(
  options: DisplaySessionOptions,
): DisplaySession {
  const device: BrowserDisplay = createBrowserDisplay({
    fetch: options.fetch,
    storage: options.storage,
    timers: options.timers,
    hwId: options.hwId,
    fw: options.fw,
    offline: options.offline,
    speed: options.speed,
  });
  const guard: TabGuard = createTabGuard({
    scope: DISPLAY_TAB_SCOPE,
    tabId: options.tabId,
    transport: options.transport,
  });

  const serverState: DisplaySessionState = {
    tabStatus: 'idle',
    holderId: null,
    display: device.getServerSnapshot(),
  };
  let state: DisplaySessionState = serverState;
  let guardState: TabGuardState = guard.getState();
  let activeStart: Promise<void> | null = null;
  const listeners = new Set<(state: DisplaySessionState) => void>();

  function publish(): void {
    const next: DisplaySessionState = {
      tabStatus: guardState.status,
      holderId: guardState.holderId,
      display: device.getState(),
    };
    if (
      next.tabStatus === state.tabStatus &&
      next.holderId === state.holderId &&
      next.display === state.display
    ) {
      return;
    }
    state = next;
    for (const listener of [...listeners]) {
      listener(next);
    }
  }

  async function syncActivity(): Promise<void> {
    if (guardState.status !== 'active') {
      activeStart = null;
      device.stop();
      return;
    }
    if (activeStart === null) {
      activeStart = device.start();
    }
    await activeStart;
  }

  device.subscribe(publish);
  guard.subscribe((next) => {
    guardState = next;
    publish();
    void syncActivity();
  });

  return {
    async start() {
      guard.acquire();
      await syncActivity();
    },
    async takeover() {
      guard.takeover();
      await syncActivity();
    },
    stop() {
      guard.release();
      activeStart = null;
      device.stop();
    },
    close() {
      guard.close();
      activeStart = null;
      device.stop();
    },
    async wake() {
      if (guardState.status !== 'active') {
        return;
      }
      await device.wake();
    },
    async pressKey(key) {
      if (guardState.status !== 'active') {
        return;
      }
      await device.pressKey(key);
    },
    async factoryReset() {
      if (guardState.status !== 'active') {
        return;
      }
      await device.factoryReset();
    },
    getState: () => state,
    getServerSnapshot: () => serverState,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
