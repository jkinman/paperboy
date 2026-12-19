/**
 * The browser view core (ticket #129, ADR 0013, web/SPEC.md → View links).
 *
 * A view is a thin sibling of the browser-device core: it polls
 * `GET /api/v1/view/frame` with a view link and presses Next/Mode through
 * `POST /api/v1/view/button`, without pairing, reporting status or being a
 * Device. The seam is the browser's HTTP call: the test mints a view link and
 * drives the core with injected fetch, timers and a resolved token, against the
 * real route handlers in process.
 */

import { readFile } from 'node:fs/promises';

import { unpackGray2 } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import {
  createBrowserView,
  VIEW_BUTTON_PATH,
  VIEW_FRAME_PATH,
  type BrowserViewOptions,
} from '../src/browser-device/view';
import { EVERY_DAY } from '../src/quiet-hours';
import { createApiHarness, type ApiHarness } from './api-harness';
import { createFakeFrameInputs } from './fake-frame-inputs';
import { createFakeTimers, type FakeTimers } from './fake-timers';

const open: ApiHarness[] = [];

async function harness(
  options?: Parameters<typeof createApiHarness>[0],
): Promise<ApiHarness> {
  const api = await createApiHarness(options);
  open.push(api);
  return api;
}

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

/** The committed hello frame with the default pinned badge: a fresh Device. */
const PINNED_FRAME_GOLDEN = new URL(
  './golden-frames/badge-pinned.gray2',
  import.meta.url,
);

async function pinnedFramePixels(): Promise<Uint8Array> {
  return unpackGray2(new Uint8Array(await readFile(PINNED_FRAME_GOLDEN)));
}

/** The committed hello frame with the cycling badge: the frame after Mode. */
const CYCLING_FRAME_GOLDEN = new URL(
  './golden-frames/badge-cycling.gray2',
  import.meta.url,
);

async function cyclingFramePixels(): Promise<Uint8Array> {
  return unpackGray2(new Uint8Array(await readFile(CYCLING_FRAME_GOLDEN)));
}

/** Two visibly different layouts: a full-width one and a right-half one. */
function helloWidgets(x: number, w: number) {
  return [{ id: 'hello', type: 'hello' as const, box: { x, y: 0, w, h: 480 } }];
}

/** Seeds the same two layouts (`full` then `half`) into the given Device. */
async function twoLayouts(
  api: ApiHarness,
  deviceIds: readonly string[],
): Promise<{ full: string; half: string }> {
  const full = await api.seedLayout({
    id: 'full',
    name: 'Full',
    widgets: helloWidgets(0, 800),
  });
  const half = await api.seedLayout({
    id: 'half',
    name: 'Half',
    widgets: helloWidgets(400, 400),
  });
  for (const deviceId of deviceIds) {
    await api.dashboard.addLayout(deviceId, full.id);
    await api.dashboard.addLayout(deviceId, half.id);
  }
  return { full: full.id, half: half.id };
}

/** Opens one view core, routing its calls through the real handlers. */
function openView(
  api: ApiHarness,
  token: string,
  overrides: Partial<BrowserViewOptions> = {},
) {
  const timers = createFakeTimers();
  const requests: { readonly input: string; readonly init?: RequestInit }[] =
    [];
  let networkDown = false;
  const view = createBrowserView({
    fetch: (input, init) => {
      requests.push({ input, init });
      if (networkDown) {
        return Promise.reject(new Error('network down'));
      }
      return api.request(input, init);
    },
    timers,
    resolveToken: () => token,
    ...overrides,
  });
  return {
    view,
    timers,
    requests,
    setNetworkDown: (down: boolean) => {
      networkDown = down;
    },
  };
}

/** Requests to one path, in call order. */
function callsTo(
  tab: { readonly requests: readonly { input: string }[] },
  path: string,
) {
  return tab.requests.filter(
    (request) => new URL(request.input, 'http://paperboy.test').pathname === path,
  );
}

describe('browser view core: polling and 304', () => {
  it('polls the view frame with the link token, decodes it and follows X-Paperboy-Next', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');
    const tab = openView(api, token);

    await tab.view.start();

    const state = tab.view.getState();
    expect(state.status).toBe('ready');
    expect(state.frame?.format).toBe('gray2');
    expect(state.frame?.refresh).toBe('full');
    expect(state.frame?.pixels).toEqual(await pinnedFramePixels());
    expect(state.nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);

    expect(tab.requests[0]!.input).toBe(VIEW_FRAME_PATH);
    const headers = new Headers(tab.requests[0]!.init?.headers);
    expect(headers.get('authorization')).toBe(`Bearer ${token}`);
    // The first poll has no pixels yet, so it must not offer an ETag.
    expect(headers.get('if-none-match')).toBeNull();
    // A view is not a Device: opening it creates no Device row.
    expect(await api.dashboard.listDevices()).toHaveLength(1);
  });

  it('answers a matching If-None-Match with a 304 and keeps its frame', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');
    const tab = openView(api, token);
    await tab.view.start();
    const pixels = Uint8Array.from(tab.view.getState().frame!.pixels);
    // The Device's own frame carries the same ETag the view was given.
    const etag = (await api.view(token).getFrame()).etag;
    expect(etag).toBeTruthy();

    api.clock.advance(60_000);
    await tab.timers.fire();

    const second = tab.requests[1]!;
    expect(second.input).toBe(VIEW_FRAME_PATH);
    expect(new Headers(second.init?.headers).get('if-none-match')).toBe(etag);
    const state = tab.view.getState();
    expect(state.status).toBe('ready');
    expect(state.frame!.pixels).toEqual(pixels);
    expect(tab.timers.pendingMs).toBe(60_000);
  });

  it('sleeps through quiet hours and wakes at once, following the resumed schedule', async () => {
    const api = await harness({
      now: '2026-01-05T23:00:00.000Z',
      frameInputs: createFakeFrameInputs({}),
    });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night',
      widgets: [
        { id: 'hello', type: 'hello', box: { x: 0, y: 0, w: 800, h: 480 } },
      ],
    });
    await api.settings.createQuietHours({
      name: 'Night',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });
    const { token } = await api.viewLinks.mint('dev');
    const tab = openView(api, token);

    await tab.view.start();

    // Quiet hours are open: the server told the view to sleep until 07:00.
    expect(tab.view.getState().nextPollSeconds).toBe(8 * 60 * 60);
    expect(tab.timers.pendingMs).toBe(8 * 60 * 60 * 1000);

    // Quiet hours end while the view sleeps. Waking it cancels the long wait,
    // polls now, and schedules the next poll from that answer.
    api.clock.set('2026-01-06T07:00:30.000Z');
    await tab.view.wake();

    expect(tab.view.getState().nextPollSeconds).toBe(60);
    expect(tab.timers.pendingMs).toBe(60_000);
  });
});

describe('browser view core: keys', () => {
  it('posts Next through the view button and changes the real Device’s layout', async () => {
    const api = await harness();
    const { full, half } = await twoLayouts(api, ['dev']);
    // The seeded Device's own frame is the default layout until Next.
    const { token } = await api.viewLinks.mint('dev');
    const tab = openView(api, token);
    await tab.view.start();
    expect((await api.deviceRecord(api.devToken))!.activeLayoutId).toBe(full);

    await tab.view.pressKey('next');

    expect(tab.view.getState().status).toBe('ready');
    expect(callsTo(tab, VIEW_BUTTON_PATH)).toHaveLength(1);
    expect(tab.view.getState().frame).not.toBeNull();
    expect((await api.deviceRecord(api.devToken))!.activeLayoutId).toBe(half);
  });

  it('posts Mode through the view button and draws the Device’s new frame', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');
    const tab = openView(api, token);
    await tab.view.start();

    await tab.view.pressKey('mode');

    const state = tab.view.getState();
    expect(callsTo(tab, VIEW_BUTTON_PATH)).toHaveLength(1);
    expect(state.frame!.refresh).toBe('full');
    expect(state.frame!.pixels).toEqual(await cyclingFramePixels());
    expect((await api.deviceRecord(api.devToken))!.mode).toBe('cycling');
  });

  it('re-fetches and repaints the current frame on Full, without the stored ETag', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');
    const tab = openView(api, token);
    await tab.view.start();
    const before = tab.requests.length;

    await tab.view.pressKey('full');

    // A fresh 200 poll, not a `?full=1` and not a 304.
    const fresh = tab.requests[tab.requests.length - 1]!;
    expect(fresh.input).toBe(VIEW_FRAME_PATH);
    expect(new Headers(fresh.init?.headers).get('if-none-match')).toBeNull();
    expect(tab.requests.length).toBe(before + 1);
    expect(tab.view.getState().frame).not.toBeNull();
    expect(tab.view.getState().status).toBe('ready');
  });
});

describe('browser view core: revoked and offline', () => {
  it('stops polling and clears the token when the link is revoked', async () => {
    const api = await harness();
    const { id, token } = await api.viewLinks.mint('dev');
    let revoked = 0;
    const tab = openView(api, token, {
      onRevoked: () => {
        revoked += 1;
      },
    });
    await tab.view.start();

    expect(await api.viewLinks.revoke(id)).toBe(true);
    api.clock.advance(60_000);
    await tab.timers.fire();

    const state = tab.view.getState();
    expect(state.status).toBe('revoked');
    expect(state.nextPollSeconds).toBeNull();
    expect(state.frame).not.toBeNull();
    expect(revoked).toBe(1);
    expect(tab.timers.pendingMs).toBeNull();

    // Once revoked it makes no further calls, even when woken or pressed.
    const settled = tab.requests.length;
    await tab.view.wake();
    await tab.view.pressKey('next');
    await tab.view.pressKey('mode');
    expect(tab.requests.length).toBe(settled);
    expect(revoked).toBe(1);
  });

  it('shows the missing-link state when no token can be resolved, without a request or clearing', async () => {
    const api = await harness();
    let revoked = 0;
    const tab = openView(api, 'unused', {
      resolveToken: () => null,
      onRevoked: () => {
        revoked += 1;
      },
    });

    await tab.view.start();

    const state = tab.view.getState();
    expect(state.status).toBe('missing');
    expect(state.nextPollSeconds).toBeNull();
    expect(tab.requests).toHaveLength(0);
    // A missing link is not a revoked one: nothing is cleared.
    expect(revoked).toBe(0);
    expect(tab.timers.pendingMs).toBeNull();

    // Once stopped for a missing link it makes no further calls, even when
    // woken or pressed.
    await tab.view.wake();
    await tab.view.pressKey('next');
    expect(tab.requests).toHaveLength(0);
    expect(revoked).toBe(0);
  });

  it('keeps the last frame, backs off and shows the offline badge after three failures', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');
    const tab = openView(api, token);
    await tab.view.start();
    const pixels = Uint8Array.from(tab.view.getState().frame!.pixels);

    tab.setNetworkDown(true);
    api.clock.advance(60_000);
    await tab.timers.fire();
    expect(tab.view.getState().failedAttempts).toBe(1);
    expect(tab.view.getState().offlineBadge).toBe(false);
    expect(tab.timers.pendingMs).toBe(60_000);

    await tab.timers.fire();
    expect(tab.view.getState().failedAttempts).toBe(2);
    expect(tab.timers.pendingMs).toBe(120_000);

    await tab.timers.fire();
    expect(tab.view.getState().offlineBadge).toBe(true);
    expect(tab.view.getState().frame!.pixels).toEqual(pixels);
    expect(tab.timers.pendingMs).toBe(300_000);

    // Next and Mode are ignored while offline; Full still re-fetches.
    const callsBefore = callsTo(tab, VIEW_BUTTON_PATH).length;
    await tab.view.pressKey('next');
    await tab.view.pressKey('mode');
    expect(callsTo(tab, VIEW_BUTTON_PATH)).toHaveLength(callsBefore);

    tab.setNetworkDown(false);
    await tab.timers.fire();
    const state = tab.view.getState();
    expect(state.failedAttempts).toBe(0);
    expect(state.offlineBadge).toBe(false);
    expect(state.status).toBe('ready');
    expect(state.frame).not.toBeNull();
  });
});

describe('browser view core: server snapshot', () => {
  it('is deterministic and token-free before start', () => {
    const view = createBrowserView({
      fetch: async () => new Response(null),
      timers: createFakeTimers(),
      resolveToken: () => 'a-secret-token',
    });

    const snapshot = view.getServerSnapshot();
    expect(view.getServerSnapshot()).toBe(view.getState());
    expect(snapshot.status).toBe('loading');
    expect(snapshot.frame).toBeNull();
    expect(snapshot.nextPollSeconds).toBeNull();
    expect(JSON.stringify(snapshot)).not.toContain('a-secret-token');
  });
});
