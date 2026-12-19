/**
 * The emulator's single-active-tab guard per hardware id (ticket #107;
 * web/SPEC.md → Device emulator).
 *
 * The seam is the public emulator interface: each `/emulator/<hwId>` tab
 * takes its guard from an injected in-memory tab hub, so the tests drive two
 * tabs for one id (and tabs for different ids) and observe only what each
 * emulator does — which one polls, which one pauses, and when the lease moves.
 */

import { afterEach, describe, expect, it } from 'vitest';

import {
  createEmulator,
  memoryStorage,
  type EmulatorStorage,
} from '../src/emulator/device';
import { createEmulatorRegistry } from '../src/emulator/registry';
import {
  createMemoryTabTransports,
  type TabLeaseTransport,
} from '../src/lib/tab-guard';
import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeTimers } from './fake-timers';

const open: ApiHarness[] = [];

async function harness(): Promise<ApiHarness> {
  const api = await createApiHarness();
  open.push(api);
  return api;
}

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

/** Opens one `/emulator/<hwId>` tab over the shared browser storage. */
function openTab(
  api: ApiHarness,
  options: {
    readonly storage: EmulatorStorage;
    readonly hwId: string;
    readonly tabTransport: TabLeaseTransport;
    readonly tabId: string;
  },
) {
  const timers = createFakeTimers();
  const emulator = createEmulator({
    storage: options.storage,
    hwId: options.hwId,
    timers,
    fetch: (input, init) => api.request(input, init),
    tabTransport: options.tabTransport,
    tabId: options.tabId,
  });
  return { timers, emulator };
}

/** Opens, pairs and polls one tab for a hardware id, the active first tab. */
async function pairedFirstTab(
  api: ApiHarness,
  storage: EmulatorStorage,
  tabs: ReturnType<typeof createMemoryTabTransports>,
  hwId: string,
) {
  const first = openTab(api, {
    storage,
    hwId,
    tabTransport: tabs.connect(`emulator/${hwId}`),
    tabId: 'tab-a',
  });
  await first.emulator.start();
  await api.dashboard.pairByCode(first.emulator.getState().pairingCode!);
  await first.timers.fire();
  return first;
}

describe('emulator single-tab guard', () => {
  it('makes a second tab for the same emulator id wait without polling', async () => {
    const api = await harness();
    const storage = memoryStorage();
    const tabs = createMemoryTabTransports();
    const hwId = 'emu-shared';
    const first = await pairedFirstTab(api, storage, tabs, hwId);

    expect(first.emulator.getTabState()).toEqual({
      status: 'active',
      holderId: 'tab-a',
    });
    expect(first.timers.pendingMs).toBe(60_000);

    const second = openTab(api, {
      storage,
      hwId,
      tabTransport: tabs.connect(`emulator/${hwId}`),
      tabId: 'tab-b',
    });
    await second.emulator.start();

    expect(second.emulator.getTabState()).toEqual({
      status: 'waiting',
      holderId: 'tab-a',
    });
    // The waiting tab neither polls nor schedules a timer.
    expect(second.timers.pendingMs).toBeNull();
    expect(second.emulator.getState().log).toEqual([]);
    // The active tab is untouched.
    expect(first.emulator.getTabState().status).toBe('active');
    expect(first.timers.pendingMs).toBe(60_000);
  });

  it('pauses the first tab on takeover and polls and presses keys only in the second', async () => {
    const api = await harness();
    const storage = memoryStorage();
    const tabs = createMemoryTabTransports();
    const hwId = 'emu-takeover';
    const first = await pairedFirstTab(api, storage, tabs, hwId);
    const second = openTab(api, {
      storage,
      hwId,
      tabTransport: tabs.connect(`emulator/${hwId}`),
      tabId: 'tab-b',
    });
    await second.emulator.start();
    expect(second.emulator.getTabState().status).toBe('waiting');

    await second.emulator.takeover();

    expect(second.emulator.getTabState()).toEqual({
      status: 'active',
      holderId: 'tab-b',
    });
    expect(first.emulator.getTabState()).toEqual({
      status: 'passive',
      holderId: 'tab-b',
    });
    // The first tab stopped its poll timer; the second now polls the shared
    // credential and draws the current frame before scheduling the next poll.
    expect(first.timers.pendingMs).toBeNull();
    expect(second.timers.pendingMs).toBe(60_000);
    expect(second.emulator.getState().log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame',
      status: 200,
    });
    expect(second.emulator.getState().frame).not.toBeNull();

    // Key presses in the paused tab do nothing; the active tab's work.
    const pausedLogLength = first.emulator.getState().log.length;
    await first.emulator.pressKey('next');
    await first.emulator.pressKey('mode');
    expect(first.emulator.getState().log.length).toBe(pausedLogLength);
    expect(first.timers.pendingMs).toBeNull();

    await second.emulator.pressKey('mode');
    expect(second.emulator.getState().log[0]).toMatchObject({
      method: 'POST',
      path: '/api/v1/button',
      status: 200,
    });

    // A paused tab cannot factory-reset the shared credential either.
    const token = createEmulatorRegistry(storage).get(hwId)?.token;
    expect(token).toBeTruthy();
    await first.emulator.factoryReset();
    expect(createEmulatorRegistry(storage).get(hwId)?.token).toBe(token);
  });

  it('automatically activates a waiting tab when the active tab stops', async () => {
    const api = await harness();
    const storage = memoryStorage();
    const tabs = createMemoryTabTransports();
    const hwId = 'emu-auto';
    const first = await pairedFirstTab(api, storage, tabs, hwId);
    const second = openTab(api, {
      storage,
      hwId,
      tabTransport: tabs.connect(`emulator/${hwId}`),
      tabId: 'tab-b',
    });
    await second.emulator.start();
    expect(second.emulator.getTabState().status).toBe('waiting');

    first.emulator.stop();

    expect(first.emulator.getTabState().status).toBe('idle');
    expect(second.emulator.getTabState()).toEqual({
      status: 'active',
      holderId: 'tab-b',
    });
    // Settle the automatic activation and prove it is really polling.
    await second.emulator.start();
    expect(second.timers.pendingMs).toBe(60_000);
    expect(second.emulator.getState().log[0]).toMatchObject({
      method: 'GET',
      path: '/api/v1/frame',
      status: 200,
    });
    expect(second.emulator.getState().frame).not.toBeNull();
  });

  it('runs different emulator ids independently and both poll', async () => {
    const api = await harness();
    const storage = memoryStorage();
    const tabs = createMemoryTabTransports();
    const alpha = openTab(api, {
      storage,
      hwId: 'emu-alpha',
      tabTransport: tabs.connect('emulator/emu-alpha'),
      tabId: 'alpha-tab',
    });
    const beta = openTab(api, {
      storage,
      hwId: 'emu-beta',
      tabTransport: tabs.connect('emulator/emu-beta'),
      tabId: 'beta-tab',
    });

    await alpha.emulator.start();
    await beta.emulator.start();
    expect(alpha.emulator.getTabState().status).toBe('active');
    expect(beta.emulator.getTabState().status).toBe('active');

    await api.dashboard.pairByCode(alpha.emulator.getState().pairingCode!);
    await api.dashboard.pairByCode(beta.emulator.getState().pairingCode!);
    await alpha.timers.fire();
    await beta.timers.fire();

    for (const tab of [alpha, beta]) {
      expect(tab.emulator.getState().phase).toBe('ready');
      expect(tab.timers.pendingMs).toBe(60_000);
    }
    expect(alpha.emulator.getState().deviceId).not.toBe(
      beta.emulator.getState().deviceId,
    );

    // Taking over one emulator id leaves another id's tab polling untouched.
    const alphaSecond = openTab(api, {
      storage,
      hwId: 'emu-alpha',
      tabTransport: tabs.connect('emulator/emu-alpha'),
      tabId: 'alpha-tab-2',
    });
    await alphaSecond.emulator.start();
    await alphaSecond.emulator.takeover();

    expect(alpha.emulator.getTabState().status).toBe('passive');
    expect(alphaSecond.emulator.getTabState().status).toBe('active');
    expect(beta.emulator.getTabState().status).toBe('active');
    expect(beta.timers.pendingMs).toBe(60_000);
    await beta.emulator.pressKey('next');
    expect(beta.emulator.getState().log[0]).toMatchObject({
      method: 'POST',
      path: '/api/v1/button',
      status: 200,
    });
  });
});
