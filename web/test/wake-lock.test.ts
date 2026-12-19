import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { createBrowserView } from '../src/browser-device/view';
import {
  createDisplayWakeLock,
  isQuietHoursSleep,
  shouldHoldWakeLock,
  type DisplayVisibility,
  type ScreenWakeLockApi,
  type WakeLockEnvironment,
  type WakeLockPolicyInput,
} from '../src/display/wake-lock';
import { EVERY_DAY } from '../src/quiet-hours';
import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeFrameInputs } from './fake-frame-inputs';
import { createFakeTimers, type FakeTimers } from './fake-timers';

const activeVisible: WakeLockPolicyInput = {
  visibility: 'visible',
  nextPollSeconds: 60,
};

describe('wake-lock policy', () => {
  it('holds the lock while visible and loading', () => {
    expect(
      shouldHoldWakeLock({ ...activeVisible, nextPollSeconds: null }),
    ).toBe(true);
  });

  it('holds the lock while visible and polling normally', () => {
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

function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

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

async function openViewTab(
  api: ApiHarness,
  options: {
    readonly deviceId?: string;
    readonly token?: string;
    readonly timers?: FakeTimers;
    readonly supportedWakeLock?: boolean;
    readonly rejectWakeLock?: boolean;
  } = {},
) {
  const deviceId = options.deviceId ?? 'dev';
  const token = options.token ?? (await api.viewLinks.mint(deviceId)).token;
  const timers = options.timers ?? createFakeTimers();
  const requests: { readonly input: string; readonly init?: RequestInit }[] =
    [];
  const view = createBrowserView({
    timers,
    fetch: (input, init) => {
      requests.push({ input, init });
      return api.request(input, init);
    },
    resolveToken: () => token,
  });
  const wake = fakeWakeLockEnvironment(options.supportedWakeLock ?? true);
  wake.state.rejectNext = options.rejectWakeLock ?? false;
  const controller = createDisplayWakeLock(view, wake.environment);
  cleanups.push(() => {
    controller.close();
    view.stop();
  });
  return { view, timers, requests, token, wake, controller };
}

describe('view wake-lock shell wiring', () => {
  it('holds the lock while visible, releases when hidden, and reacquires on return', async () => {
    const api = await harness();
    const tab = await openViewTab(api);

    await tab.view.start();
    await settle();
    expect(tab.wake.state.active).toBe(1);
    expect(tab.view.getState().status).toBe('ready');
    expect(tab.view.getState().nextPollSeconds).toBe(60);

    tab.wake.setVisibility('hidden');
    await settle();
    expect(tab.wake.state.active).toBe(0);
    expect(tab.wake.state.releases).toBe(1);

    const requestsBefore = tab.requests.length;
    tab.wake.setVisibility('visible');
    await settle();
    expect(tab.wake.state.active).toBe(1);
    expect(tab.wake.state.requests).toBe(2);
    expect(tab.requests.length).toBeGreaterThan(requestsBefore);
    const lastPoll = tab.requests.at(-1)!;
    expect(new URL(lastPoll.input, 'http://paperboy.test').pathname).toBe(
      '/api/v1/view/frame',
    );
    expect(
      new Headers(lastPoll.init?.headers).get('if-none-match'),
    ).toBeTruthy();
    expect(tab.view.getState().nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);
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
    await api.settings.createQuietHours({
      name: 'Night',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    const tab = await openViewTab(api);
    await tab.view.start();
    await settle();

    expect(tab.view.getState().nextPollSeconds).toBe(8 * 60 * 60);
    expect(tab.timers.pendingMs).toBe(8 * 60 * 60 * 1000);
    expect(tab.wake.state.active).toBe(0);
    expect(tab.wake.state.releases).toBe(1);

    const framePollsBefore = tab.requests.filter((request) =>
      request.input.startsWith('/api/v1/view/frame'),
    ).length;

    api.clock.set('2026-01-06T07:00:30.000Z');
    tab.wake.setVisibility('hidden');
    await settle();
    tab.wake.setVisibility('visible');
    await settle();

    const framePolls = tab.requests.filter((request) =>
      request.input.startsWith('/api/v1/view/frame'),
    );
    expect(framePolls).toHaveLength(framePollsBefore + 1);
    expect(
      new Headers(framePolls.at(-1)!.init?.headers).get('if-none-match'),
    ).toBeTruthy();
    expect(tab.view.getState().nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);
    expect(tab.wake.state.active).toBe(1);
  });

  it('runs silently when Wake Lock is missing or rejected, retrying after a pointer gesture', async () => {
    const api = await harness();

    const unsupported = await openViewTab(api, { supportedWakeLock: false });
    await unsupported.view.start();
    await settle();
    expect(unsupported.wake.state.requests).toBe(0);
    expect(unsupported.view.getState().status).toBe('ready');
    expect(unsupported.view.getState().frame).not.toBeNull();
    expect(unsupported.timers.pendingMs).toBe(60_000);

    const rejected = await openViewTab(api, { rejectWakeLock: true });
    await rejected.view.start();
    await settle();
    expect(rejected.wake.state.requests).toBe(1);
    expect(rejected.wake.state.active).toBe(0);

    rejected.wake.gesture();
    await settle();
    expect(rejected.wake.state.requests).toBe(2);
    expect(rejected.wake.state.active).toBe(1);
    expect(rejected.view.getState().status).toBe('ready');
    expect(rejected.timers.pendingMs).toBe(60_000);
  });
});
