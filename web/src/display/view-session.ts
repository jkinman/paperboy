/**
 * A view's tab-coordinated session (ticket #129, ADR 0013, web/SPEC.md → View
 * links → one tab at a time).
 *
 * It wraps one Device's view core ({@link ../browser-device/view}) with the
 * shared single-active-tab guard, scoped per Device id (`display:<deviceId>`),
 * so two different Devices can be viewed in two tabs at once while the same
 * Device in two tabs competes for one lease. Only the active tab runs the view:
 * it starts polling when it becomes active and stops when another tab takes
 * over, exactly as any single-active-tab shell does.
 */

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

/** The tab-guard scope shared by every tab viewing one Device. */
export function viewScope(deviceId: string): string {
  return `display:${deviceId}`;
}

/** Everything a view shell renders: the lease state and the view. */
export interface ViewSessionState {
  /** This tab's part in the single-active-tab guard. */
  readonly tabStatus: TabGuardStatus;
  /** The tab holding the Device's lease, or null when it is free. */
  readonly holderId: string | null;
  /** The view state (meaningful while this tab is active). */
  readonly display: BrowserViewState;
}

export interface ViewSessionOptions {
  /** The Device whose frame this view shows. */
  readonly deviceId: string;
  /** The shell's `fetch`: the browser's, or the in-process routes in a test. */
  readonly fetch: BrowserViewOptions['fetch'];
  /** The shell's timers; the browser's when omitted. */
  readonly timers?: BrowserViewOptions['timers'];
  /** Resolves the view token when the view starts. */
  readonly resolveToken: BrowserViewOptions['resolveToken'];
  /** Called when the link is rejected, so the shell can clear its token. */
  readonly onRevoked?: BrowserViewOptions['onRevoked'];
  /** This tab's guard identity; generated when omitted. */
  readonly tabId?: string;
  /** The tab-coordination transport; the browser's when omitted. */
  readonly transport?: TabLeaseTransport;
}

/** One view tab's session: the view plus its single-active-tab guard. */
export interface ViewSession {
  /** Joins the guard and runs the view if this tab becomes active. */
  start(): Promise<void>;
  /** Takes the lease from another tab, pausing it and running the view here. */
  takeover(): Promise<void>;
  /** Stops the view and releases the lease, letting a waiting tab activate. */
  stop(): void;
  /** Releases the lease and frees the guard's browser resources. */
  close(): void;
  /** Resumes the view at once; ignored while this tab is not active. */
  wake(): Promise<void>;
  /** Presses a panel key; ignored while this tab is not active. */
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
