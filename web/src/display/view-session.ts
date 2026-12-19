import { realTimers, type BrowserDeviceKey } from '../browser-device/core';
import {
  createBrowserView,
  type BrowserViewOptions,
  type BrowserViewState,
} from '../browser-device/view';
import {
  createTabGuard,
  type TabGuard,
  type TabGuardState,
  type TabGuardStatus,
  type TabLeaseTransport,
} from '../lib/tab-guard';

export function viewScope(deviceId: string): string {
  return `display:${deviceId}`;
}

export interface ViewSessionState {
  readonly tabStatus: TabGuardStatus;
  readonly holderId: string | null;
  readonly display: BrowserViewState;
}

export interface ViewSessionOptions {
  readonly deviceId: string;
  readonly fetch: BrowserViewOptions['fetch'];
  readonly timers?: BrowserViewOptions['timers'];
  readonly resolveToken: BrowserViewOptions['resolveToken'];
  readonly onRevoked?: BrowserViewOptions['onRevoked'];
  readonly tabId?: string;
  readonly transport?: TabLeaseTransport;
}

export interface ViewSession {
  start(): Promise<void>;
  takeover(): Promise<void>;
  stop(): void;
  close(): void;
  wake(): Promise<void>;
  pressKey(key: BrowserDeviceKey): Promise<void>;
  getState(): ViewSessionState;
  getServerSnapshot(): ViewSessionState;
  subscribe(listener: (state: ViewSessionState) => void): () => void;
}

export function createViewSession(options: ViewSessionOptions): ViewSession {
  const { tabId, transport, deviceId, resolveToken, onRevoked, timers, fetch } =
    options;
  const view = createBrowserView({
    fetch,
    resolveToken,
    onRevoked,
    timers: timers ?? realTimers,
  });
  let guard: TabGuard | null = null;

  const serverState: ViewSessionState = {
    tabStatus: 'idle',
    holderId: null,
    display: view.getServerSnapshot(),
  };
  let state: ViewSessionState = serverState;
  let guardState: TabGuardState = { status: 'idle', holderId: null };
  let activeStart: Promise<void> | null = null;
  const listeners = new Set<(state: ViewSessionState) => void>();

  function publish(): void {
    const next: ViewSessionState = {
      tabStatus: guardState.status,
      holderId: guardState.holderId,
      display: view.getState(),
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
      view.stop();
      return;
    }
    if (activeStart === null) {
      activeStart = view.start();
    }
    await activeStart;
  }

  function ensureGuard(): TabGuard {
    if (guard !== null) {
      return guard;
    }
    const created = createTabGuard({
      scope: viewScope(deviceId),
      tabId,
      transport,
    });
    created.subscribe((next) => {
      guardState = next;
      publish();
      void syncActivity();
    });
    guard = created;
    guardState = created.getState();
    return created;
  }

  view.subscribe(publish);

  return {
    async start() {
      ensureGuard().acquire();
      await syncActivity();
    },
    async takeover() {
      ensureGuard().takeover();
      await syncActivity();
    },
    stop() {
      guard?.release();
      activeStart = null;
      view.stop();
    },
    close() {
      const current = guard;
      guard = null;
      current?.close();
      activeStart = null;
      view.stop();
    },
    async wake() {
      if (guardState.status !== 'active') {
        return;
      }
      await view.wake();
    },
    async pressKey(key) {
      if (guardState.status !== 'active') {
        return;
      }
      await view.pressKey(key);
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
