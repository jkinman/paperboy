/**
 * The browser display's Screen Wake Lock policy (ticket #106, web/SPEC.md →
 * Browser display → Awake and asleep).
 *
 * The policy is pure: given the tab's guard state, whether it is visible, and
 * the server's last `X-Paperboy-Next`, it says whether the display should hold
 * a wake lock. The shell is the thin glue that applies it to the browser API.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { memoryStorage } from '../src/browser-device/core';
import { createDisplaySession } from '../src/display/session';
import {
  createDisplayWakeLock,
  isQuietHoursSleep,
  shouldHoldWakeLock,
  type DisplayVisibility,
  type ScreenWakeLockApi,
  type WakeLockEnvironment,
  type WakeLockPolicyInput,
} from '../src/display/wake-lock';
import {
  createMemoryTabTransports,
  type MemoryTabTransports,
} from '../src/lib/tab-guard';
import { EVERY_DAY } from '../src/schedule';
import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeFrameInputs } from './fake-frame-inputs';
import { createFakeTimers, type FakeTimers } from './fake-timers';

const activeVisible: WakeLockPolicyInput = {
  tabStatus: 'active',
  visibility: 'visible',
  nextPollSeconds: 60,
};

describe('wake-lock policy', () => {
  it('holds the lock while active, visible and pairing', () => {
    expect(
      shouldHoldWakeLock({ ...activeVisible, nextPollSeconds: null }),
    ).toBe(true);
  });

  it('holds the lock while active, visible and polling normally', () => {
    expect(shouldHoldWakeLock({ ...activeVisible, nextPollSeconds: 60 })).toBe(
      true,
    );
    expect(shouldHoldWakeLock({ ...activeVisible, nextPollSeconds: 30 })).toBe(
      true,
    );
  });

  it('releases the lock while the tab is hidden', () => {
    expect(
      shouldHoldWakeLock({ ...activeVisible, visibility: 'hidden' }),
    ).toBe(false);
  });

  it('releases the lock while the tab is passive, waiting or idle', () => {
    expect(
      shouldHoldWakeLock({ ...activeVisible, tabStatus: 'passive' }),
    ).toBe(false);
    expect(
      shouldHoldWakeLock({ ...activeVisible, tabStatus: 'waiting' }),
    ).toBe(false);
    expect(shouldHoldWakeLock({ ...activeVisible, tabStatus: 'idle' })).toBe(
      false,
    );
  });

  it('releases the lock during a quiet-hours sleep longer than the normal poll', () => {
    expect(
      shouldHoldWakeLock({ ...activeVisible, nextPollSeconds: 61 }),
    ).toBe(false);
    expect(
      shouldHoldWakeLock({ ...activeVisible, nextPollSeconds: 8 * 60 * 60 }),
    ).toBe(false);
  });

  it('treats only a server interval longer than 60 s as quiet-hours sleep', () => {
    expect(isQuietHoursSleep(null)).toBe(false);
    expect(isQuietHoursSleep(30)).toBe(false);
    expect(isQuietHoursSleep(60)).toBe(false);
    expect(isQuietHoursSleep(61)).toBe(true);
    expect(isQuietHoursSleep(8 * 60 * 60)).toBe(true);
  });
});

const open: ApiHarness[] = [];
const cleanups: (() => void)[] = [];

async function harness(
  options?: Parameters<typeof createApiHarness>[0],
): Promise<ApiHarness> {
  const api = await createApiHarness(options);
  open.push(api);
  return api;
}

afterEach(async () => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

/** Lets async requests and promise callbacks settle. */
function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** A controllable Screen Wake Lock API and document visibility for tests. */
function fakeWakeLockEnvironment(supported = true) {
  let visibility: DisplayVisibility = 'visible';
  const visibilityListeners = new Set<() => void>();
  const gestureListeners = new Set<() => void>();
  const state = { requests: 0, releases: 0, active: 0, rejectNext: false };
  const wakeLock: ScreenWakeLockApi | null = supported
    ? {
        async request(type) {
          expect(type).toBe('screen');
          state.requests += 1;
          if (state.rejectNext) {
            state.rejectNext = false;
            throw new Error('NotAllowedError');
          }
          let released = false;
          const releaseListeners = new Set<() => void>();
          state.active += 1;
          return {
            get released() {
              return released;
            },
            async release() {
              if (released) {
                return;
              }
              released = true;
              state.releases += 1;
              state.active -= 1;
              for (const listener of [...releaseListeners]) {
                listener();
              }
            },
            addEventListener(_type, listener) {
              releaseListeners.add(listener);
            },
            removeEventListener(_type, listener) {
              releaseListeners.delete(listener);
            },
          };
        },
      }
    : null;
  const environment: WakeLockEnvironment = {
    wakeLock,
    visibilityState: () => visibility,
    addVisibilityChangeListener(listener) {
      visibilityListeners.add(listener);
      return () => visibilityListeners.delete(listener);
    },
    addGestureListener(listener) {
      gestureListeners.add(listener);
      return () => gestureListeners.delete(listener);
    },
  };
  return {
    environment,
    state,
    setVisibility(next: DisplayVisibility) {
      visibility = next;
      for (const listener of [...visibilityListeners]) {
        listener();
      }
    },
    gesture() {
      for (const listener of [...gestureListeners]) {
        listener();
      }
    },
  };
}

/** Opens a `/display` tab on a browser profile with fake timers and wake lock. */
function openDisplayTab(
  api: ApiHarness,
  tabs: MemoryTabTransports,
  options: {
    readonly tabId?: string;
    readonly storage?: ReturnType<typeof memoryStorage>;
    readonly timers?: FakeTimers;
    readonly supportedWakeLock?: boolean;
  } = {},
) {
  const storage = options.storage ?? memoryStorage();
  const timers = options.timers ?? createFakeTimers();
  const requests: { readonly input: string; readonly init?: RequestInit }[] =
    [];
  const session = createDisplaySession({
    storage,
    timers,
    tabId: options.tabId ?? 'tab-a',
    transport: tabs.connect('display'),
    fetch: (input, init) => {
      requests.push({ input, init });
      return api.request(input, init);
    },
  });
  const wake = fakeWakeLockEnvironment(options.supportedWakeLock ?? true);
  const controller = createDisplayWakeLock(session, wake.environment);
  cleanups.push(() => {
    controller.close();
    session.close();
  });
  return { session, storage, timers, requests, wake, controller };
}

/** Pairs the display tab through the dashboard so it has drawn its first Frame. */
async function pairTab(api: ApiHarness, tab: ReturnType<typeof openDisplayTab>) {
  await api.dashboard.pairByCode(tab.session.getState().display.pairingCode!);
  await tab.timers.fire();
}

describe('display wake-lock shell wiring', () => {
  it('holds the lock while active/visible, releases when hidden, and reacquires on return', async () => {
    const api = await harness();
    const tabs = createMemoryTabTransports();
    const tab = openDisplayTab(api, tabs);

    await tab.session.start();
    await settle();
    expect(tab.wake.state.active).toBe(1);
    expect(tab.session.getState().display.phase).toBe('pairing');

    await pairTab(api, tab);
    await settle();
    expect(tab.session.getState().display.nextPollSeconds).toBe(60);
    expect(tab.wake.state.active).toBe(1);

    tab.wake.setVisibility('hidden');
    await settle();
    expect(tab.wake.state.active).toBe(0);
    expect(tab.wake.state.releases).toBe(1);

    const requestsBefore = tab.requests.length;
    tab.wake.setVisibility('visible');
    await settle();
    expect(tab.wake.state.active).toBe(1);
    expect(tab.wake.state.requests).toBe(2);
    // Returning to view resumes immediately instead of waiting for the timer.
    expect(tab.requests.length).toBeGreaterThan(requestsBefore);
    expect(tab.session.getState().display.log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame',
      status: 304,
    });
    expect(tab.timers.pendingMs).toBe(60_000);
  });

  it('holds the lock only for the active tab, releasing it when another tab takes over', async () => {
    const api = await harness();
    const tabs = createMemoryTabTransports();
    const first = openDisplayTab(api, tabs, { tabId: 'tab-a' });
    await first.session.start();
    await settle();
    expect(first.wake.state.active).toBe(1);

    const second = openDisplayTab(api, tabs, {
      tabId: 'tab-b',
      storage: first.storage,
    });
    await second.session.start();
    await settle();
    expect(first.session.getState().tabStatus).toBe('active');
    expect(second.session.getState().tabStatus).toBe('waiting');
    expect(second.wake.state.requests).toBe(0);
    expect(second.wake.state.active).toBe(0);

    await second.session.takeover();
    await settle();
    expect(first.session.getState().tabStatus).toBe('passive');
    expect(second.session.getState().tabStatus).toBe('active');
    expect(first.wake.state.active).toBe(0);
    expect(second.wake.state.active).toBe(1);
  });

  it('releases the lock during quiet-hours sleep, then reacquires and polls immediately on return', async () => {
    const api = await harness({
      now: '2026-01-05T23:00:00.000Z',
      frameInputs: createFakeFrameInputs({}),
    });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night',
      widgets: [
        {
          id: 'hello',
          type: 'hello',
          box: { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT },
        },
      ],
    });
    await api.dashboard.schedules.createQuietHours({
      name: 'Night',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    const tabs = createMemoryTabTransports();
    const tab = openDisplayTab(api, tabs);
    await tab.session.start();
    await settle();
    expect(tab.wake.state.active).toBe(1);

    await pairTab(api, tab);
    await settle();
    expect(tab.session.getState().display.nextPollSeconds).toBe(8 * 60 * 60);
    expect(tab.timers.pendingMs).toBe(8 * 60 * 60 * 1000);
    // The server told it to sleep through quiet hours: the lock is released.
    expect(tab.wake.state.active).toBe(0);
    expect(tab.wake.state.releases).toBe(1);

    const framePollsBefore = tab.requests.filter((request) =>
      request.input.startsWith('/api/v1/frame'),
    ).length;
    const etag = tab.storage.get('paperboy.display.etag');

    api.clock.set('2026-01-06T07:00:30.000Z');
    tab.wake.setVisibility('hidden');
    await settle();
    tab.wake.setVisibility('visible');
    await settle();

    // Back in view: the poll ran immediately with its ETag (cheap 304), the
    // normal 60 s cadence resumed and the lock was reacquired.
    const framePolls = tab.requests.filter((request) =>
      request.input.startsWith('/api/v1/frame'),
    );
    expect(framePolls).toHaveLength(framePollsBefore + 1);
    expect(
      new Headers(framePolls.at(-1)!.init?.headers).get('if-none-match'),
    ).toBe(etag);
    const state = tab.session.getState().display;
    expect(
      state.log.find(
        (entry) => entry.method === 'GET' && entry.path === '/api/v1/frame',
      ),
    ).toMatchObject({ status: 304 });
    expect(state.nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);
    expect(tab.wake.state.active).toBe(1);
  });

  it('runs silently when Wake Lock is missing or rejected, retrying after a pointer gesture', async () => {
    const api = await harness();
    const tabs = createMemoryTabTransports();

    // Missing Wake Lock API: pairing and polling work normally.
    const unsupported = openDisplayTab(api, tabs, {
      tabId: 'unsupported',
      supportedWakeLock: false,
    });
    await unsupported.session.start();
    await settle();
    expect(unsupported.wake.state.requests).toBe(0);
    await pairTab(api, unsupported);
    await settle();
    expect(unsupported.session.getState().display.phase).toBe('ready');
    expect(unsupported.session.getState().display.frame).not.toBeNull();
    expect(unsupported.timers.pendingMs).toBe(60_000);

    // Rejected Wake Lock request: silent, and retried on the next pointer
    // gesture once the browser allows it.
    const rejectedTabs = createMemoryTabTransports();
    const rejected = openDisplayTab(api, rejectedTabs, { tabId: 'rejected' });
    rejected.wake.state.rejectNext = true;
    await rejected.session.start();
    await settle();
    expect(rejected.wake.state.requests).toBe(1);
    expect(rejected.wake.state.active).toBe(0);
    expect(rejected.session.getState().display.phase).toBe('pairing');

    rejected.wake.gesture();
    await settle();
    expect(rejected.wake.state.requests).toBe(2);
    expect(rejected.wake.state.active).toBe(1);
    await pairTab(api, rejected);
    await settle();
    expect(rejected.session.getState().display.phase).toBe('ready');
    expect(rejected.timers.pendingMs).toBe(60_000);
  });
});
