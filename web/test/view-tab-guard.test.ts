/**
 * A view's single-active-tab guard (ticket #129, ADR 0013, web/SPEC.md → View
 * links → one tab at a time).
 *
 * The seam is the view session: it wraps a Device's view core with the shared
 * tab guard, scoped per Device id (`display:<deviceId>`), driven here through
 * the in-memory tab hub and the real route handlers. Two Devices can be viewed
 * at once; the same Device in two tabs competes for one lease.
 */

import { afterEach, describe, expect, it } from 'vitest';

import { createViewSession, viewScope } from '../src/display/view-session';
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

/** Open one view tab for `deviceId`, with `token` for its view link. */
function openTab(
  api: ApiHarness,
  tabs: MemoryTabTransports,
  options: {
    readonly deviceId: string;
    readonly token: string;
    readonly tabId?: string;
    readonly timers?: FakeTimers;
    readonly onRevoked?: () => void;
  },
) {
  const timers = options.timers ?? createFakeTimers();
  const requests: { readonly input: string; readonly init?: RequestInit }[] =
    [];
  const session = createViewSession({
    deviceId: options.deviceId,
    timers,
    tabId: options.tabId,
    onRevoked: options.onRevoked,
    transport: tabs.connect(viewScope(options.deviceId)),
    resolveToken: () => options.token,
    fetch: (input, init) => {
      requests.push({ input, init });
      return api.request(input, init);
    },
  });
  open.push({ close: async () => session.close() });
  return { session, timers, requests };
}

/** Lets in-flight route promises settle after a tab activates automatically. */
function settle(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

describe('a view’s single-active-tab guard', () => {
  it('scopes the guard per Device id', () => {
    expect(viewScope('dev-1')).not.toBe(viewScope('dev-2'));
    expect(viewScope('dev-1')).toContain('dev-1');
  });

  it('views two different Devices in two tabs at once, both active', async () => {
    const api = await harness();
    const other = await api.seedDevice({ id: 'other', token: 'other-token' });
    const first = await api.viewLinks.mint('dev');
    const second = await api.viewLinks.mint(other.id);
    const tabs = createMemoryTabTransports();

    const a = openTab(api, tabs, {
      deviceId: 'dev',
      token: first.token,
      tabId: 'tab-a',
    });
    const b = openTab(api, tabs, {
      deviceId: other.id,
      token: second.token,
      tabId: 'tab-b',
    });
    await a.session.start();
    await b.session.start();

    expect(a.session.getState().tabStatus).toBe('active');
    expect(b.session.getState().tabStatus).toBe('active');
    expect(a.requests.length).toBeGreaterThan(0);
    expect(b.requests.length).toBeGreaterThan(0);
    expect(a.session.getState().display.frame).not.toBeNull();
    expect(b.session.getState().display.frame).not.toBeNull();
  });

  it('keeps the same Device’s second tab waiting and does not poll concurrently', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');
    const tabs = createMemoryTabTransports();
    const first = openTab(api, tabs, {
      deviceId: 'dev',
      token,
      tabId: 'tab-a',
    });
    await first.session.start();

    const second = openTab(api, tabs, {
      deviceId: 'dev',
      token,
      tabId: 'tab-b',
    });
    await second.session.start();

    expect(first.session.getState().tabStatus).toBe('active');
    expect(second.session.getState().tabStatus).toBe('waiting');
    expect(second.requests).toHaveLength(0);
    expect(second.timers.pendingMs).toBeNull();

    await second.session.takeover();

    expect(second.session.getState().tabStatus).toBe('active');
    expect(first.session.getState().tabStatus).toBe('passive');
    expect(first.timers.pendingMs).toBeNull();
    expect(second.session.getState().display.frame).not.toBeNull();

    // The paused tab neither polls nor accepts keys any more.
    const paused = first.requests.length;
    await first.session.pressKey('next');
    api.clock.advance(60_000);
    expect(first.requests).toHaveLength(paused);

    const active = second.requests.length;
    await second.timers.fire();
    expect(second.requests.length).toBeGreaterThan(active);
  });

  it('automatically activates a waiting tab when the active tab stops', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');
    const tabs = createMemoryTabTransports();
    const first = openTab(api, tabs, {
      deviceId: 'dev',
      token,
      tabId: 'tab-a',
    });
    await first.session.start();
    const second = openTab(api, tabs, {
      deviceId: 'dev',
      token,
      tabId: 'tab-b',
    });
    await second.session.start();
    expect(second.session.getState().tabStatus).toBe('waiting');

    first.session.stop();
    expect(second.session.getState().tabStatus).toBe('active');

    await settle();
    expect(second.session.getState().display.frame).not.toBeNull();
    expect(second.timers.pendingMs).not.toBeNull();
  });
});
