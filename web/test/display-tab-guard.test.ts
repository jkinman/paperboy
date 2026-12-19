/**
 * The browser display's single-active-tab guard (ticket #105, web/SPEC.md →
 * Browser display → one tab at a time).
 *
 * The seam is the `/display` session: it wraps the shared browser-device core
 * with the shared tab guard, driven here through the in-memory tab hub and the
 * real route handlers. Tests observe what the owner sees — one tab polling,
 * another waiting or passive, and a waiting tab taking over or activating when
 * the active tab lets the lease go.
 */

import { afterEach, describe, expect, it } from 'vitest';

import { memoryStorage } from '../src/browser-device/core';
import { createDisplaySession } from '../src/display/session';
import {
  createMemoryTabTransports,
  type MemoryTabTransports,
} from '../src/lib/tab-guard';
import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeTimers, type FakeTimers } from './fake-timers';

const open: { readonly close: () => Promise<void> }[] = [];

async function harness(
  options?: Parameters<typeof createApiHarness>[0],
): Promise<ApiHarness> {
  const api = await createApiHarness(options);
  open.push({ close: () => api.close() });
  return api;
}

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

/** Opens one `/display` tab on a browser profile's storage. */
function openTab(
  api: ApiHarness,
  tabs: MemoryTabTransports,
  options: {
    readonly storage?: ReturnType<typeof memoryStorage>;
    readonly timers?: FakeTimers;
    readonly tabId?: string;
  } = {},
) {
  const storage = options.storage ?? memoryStorage();
  const timers = options.timers ?? createFakeTimers();
  const requests: { readonly input: string; readonly init?: RequestInit }[] =
    [];
  const session = createDisplaySession({
    storage,
    timers,
    tabId: options.tabId,
    transport: tabs.connect('display'),
    fetch: (input, init) => {
      requests.push({ input, init });
      return api.request(input, init);
    },
  });
  open.push({ close: async () => session.close() });
  return { session, storage, timers, requests };
}

/** Lets in-flight route promises settle after a tab activates automatically. */
function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** Starts a display and pairs it through the dashboard so its first Frame is drawn. */
async function pairedDisplay(
  api: ApiHarness,
  tabs: MemoryTabTransports,
  tabId: string,
) {
  const tab = openTab(api, tabs, { tabId });
  await tab.session.start();
  await api.dashboard.pairByCode(
    tab.session.getState().display.pairingCode!,
  );
  await tab.timers.fire();
  return tab;
}

describe('browser display single-tab guard', () => {
  it('keeps a second tab waiting and does not let it poll concurrently', async () => {
    const api = await harness();
    const tabs = createMemoryTabTransports();
    const first = await pairedDisplay(api, tabs, 'tab-a');
    const firstRequests = first.requests.length;

    const second = openTab(api, tabs, {
      storage: first.storage,
      tabId: 'tab-b',
    });
    await second.session.start();

    expect(first.session.getState().tabStatus).toBe('active');
    expect(second.session.getState().tabStatus).toBe('waiting');
    expect(second.requests).toHaveLength(0);
    expect(second.timers.pendingMs).toBeNull();

    // The first tab keeps polling; the waiting tab stays silent.
    api.clock.advance(60_000);
    await first.timers.fire();
    expect(first.requests.length).toBeGreaterThan(firstRequests);
    expect(second.requests).toHaveLength(0);
  });

  it('lets a waiting tab take over, pausing the first and polling on the second', async () => {
    const api = await harness();
    const tabs = createMemoryTabTransports();
    const first = await pairedDisplay(api, tabs, 'tab-a');
    const second = openTab(api, tabs, {
      storage: first.storage,
      tabId: 'tab-b',
    });
    await second.session.start();
    expect(second.session.getState().tabStatus).toBe('waiting');

    await second.session.takeover();

    expect(second.session.getState().tabStatus).toBe('active');
    expect(first.session.getState().tabStatus).toBe('passive');
    expect(first.timers.pendingMs).toBeNull();

    // The new tab picked up the profile's frame instead of relying on a blank
    // 304 poll, and polls from there on.
    const secondState = second.session.getState().display;
    expect(secondState.phase).toBe('ready');
    expect(secondState.frame).not.toBeNull();
    expect(secondState.frame?.format).toBe('gray2');

    // The paused tab neither polls nor accepts keys any more.
    const firstRequests = first.requests.length;
    await first.session.pressKey('next');
    api.clock.advance(60_000);
    expect(first.requests).toHaveLength(firstRequests);

    const secondRequests = second.requests.length;
    await second.timers.fire();
    expect(second.requests.length).toBeGreaterThan(secondRequests);
  });

  it('automatically activates a waiting tab when the active tab stops and releases', async () => {
    const api = await harness();
    const tabs = createMemoryTabTransports();
    const first = await pairedDisplay(api, tabs, 'tab-a');
    const second = openTab(api, tabs, {
      storage: first.storage,
      tabId: 'tab-b',
    });
    await second.session.start();
    expect(second.session.getState().tabStatus).toBe('waiting');

    first.session.stop();
    expect(first.session.getState().tabStatus).toBe('idle');
    expect(second.session.getState().tabStatus).toBe('active');

    await settle();
    const state = second.session.getState().display;
    expect(state.phase).toBe('ready');
    expect(state.frame).not.toBeNull();
    expect(second.timers.pendingMs).not.toBeNull();

    const secondRequests = second.requests.length;
    await second.timers.fire();
    expect(second.requests.length).toBeGreaterThan(secondRequests);
  });

  it('automatically activates a waiting tab when the active tab closes', async () => {
    const api = await harness();
    const tabs = createMemoryTabTransports();
    const first = await pairedDisplay(api, tabs, 'tab-a');
    const second = openTab(api, tabs, {
      storage: first.storage,
      tabId: 'tab-b',
    });
    await second.session.start();

    first.session.close();
    expect(second.session.getState().tabStatus).toBe('active');

    await settle();
    expect(second.session.getState().display.phase).toBe('ready');
    expect(second.session.getState().display.frame).not.toBeNull();
  });

  it('closes its tab guard transport and releases the lease on close', async () => {
    const api = await harness();
    const tabs = createMemoryTabTransports();
    const base = tabs.connect('display');
    let closed = 0;
    const session = createDisplaySession({
      storage: memoryStorage(),
      timers: createFakeTimers(),
      tabId: 'tab-close',
      transport: {
        read: () => base.read(),
        write: (holderId) => base.write(holderId),
        subscribe: (listener) => base.subscribe(listener),
        close: () => {
          closed += 1;
          base.close();
        },
      },
      fetch: (input, init) => api.request(input, init),
    });
    await session.start();
    expect(session.getState().tabStatus).toBe('active');

    session.close();

    expect(closed).toBe(1);
    expect(session.getState().tabStatus).toBe('idle');
  });

  it('reclaims the lease cleanly when the active tab reloads', async () => {
    const api = await harness();
    const tabs = createMemoryTabTransports();
    const first = await pairedDisplay(api, tabs, 'tab-a');
    const deviceId = first.session.getState().display.deviceId!;
    const hwId = first.session.getState().display.hwId;

    // A reload unloads the old page (releasing its lease) and starts a fresh
    // page on the same profile storage.
    first.session.close();
    const reloaded = openTab(api, tabs, {
      storage: first.storage,
      tabId: 'tab-a-reloaded',
    });
    await reloaded.session.start();

    expect(reloaded.session.getState().tabStatus).toBe('active');
    const state = reloaded.session.getState().display;
    expect(state.phase).toBe('ready');
    expect(state.deviceId).toBe(deviceId);
    expect(state.hwId).toBe(hwId);
    expect(state.frame).not.toBeNull();

    const devices = (await api.dashboard.listDevices()).filter(
      (device) => device.hwId === hwId,
    );
    expect(devices).toHaveLength(1);
    expect(devices[0]!.id).toBe(deviceId);

    const reloadedRequests = reloaded.requests.length;
    api.clock.advance(60_000);
    await reloaded.timers.fire();
    expect(reloaded.requests.length).toBeGreaterThan(reloadedRequests);
  });

  it('reclaims the lease when a reloaded tab starts before the old page unloads', async () => {
    const api = await harness();
    const tabs = createMemoryTabTransports();
    const first = await pairedDisplay(api, tabs, 'tab-a');
    const reloaded = openTab(api, tabs, {
      storage: first.storage,
      tabId: 'tab-a-reloaded',
    });

    await reloaded.session.start();
    expect(reloaded.session.getState().tabStatus).toBe('waiting');

    first.session.close();
    expect(reloaded.session.getState().tabStatus).toBe('active');
    await settle();
    expect(reloaded.session.getState().display.phase).toBe('ready');
    expect(reloaded.session.getState().display.frame).not.toBeNull();
  });
});
