/**
 * View links and the read-only view API (ticket #127, ADR 0013, web/SPEC.md →
 * View links).
 *
 * The seam is the browser's HTTP call: the test mints a view link, then acts as
 * a browser view against the real route handlers, asserting on the frame it
 * gets back and, crucially, on the Device state it must leave untouched. A view
 * reads one Device's frame and presses its Next/Mode keys without being that
 * Device, so a second poller must never disturb the per-device frame and poll
 * state the real unit's refresh planning diffs against.
 */

import { sql } from 'drizzle-orm';
import { PANEL_HEIGHT, PANEL_WIDTH, statusSchema, type Status } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { frames } from '../src/db/schema';
import { removeDevice } from '../src/device/devices';
import { hashToken } from '../src/device/tokens';
import { listAllViewLinks } from '../src/device/view-links';
import type { StoredWidgetInstance } from '../src/layouts/types';
import { createApiHarness, type ApiHarness } from './api-harness';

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

/** A valid status report, so a Device has a `last_status` to leave unchanged. */
const STATUS: Status = statusSchema.parse({
  fw: '0.2.0',
  awakeMs: 4200,
  wakes: 137,
  resetReason: 'power-on',
  rssi: -58,
  heapFree: 184_320,
  refreshCounts: { full: 12, fast: 40, partial: 96 },
  batteryMv: 3968,
});

/** Two visibly different layouts: a full-width one and a right-half one. */
function helloWidgets(x: number, w: number): StoredWidgetInstance[] {
  return [{ id: 'hello', type: 'hello', box: { x, y: 0, w, h: PANEL_HEIGHT } }];
}

/** Seeds the same two layouts (`full` then `half`) into every given Device. */
async function twoLayouts(
  api: ApiHarness,
  deviceIds: readonly string[],
): Promise<{ full: string; half: string }> {
  const full = await api.seedLayout({
    id: 'full',
    name: 'Full',
    widgets: helloWidgets(0, PANEL_WIDTH),
  });
  const half = await api.seedLayout({
    id: 'half',
    name: 'Half',
    widgets: helloWidgets(PANEL_WIDTH / 2, PANEL_WIDTH / 2),
  });
  for (const deviceId of deviceIds) {
    await api.dashboard.addLayout(deviceId, full.id);
    await api.dashboard.addLayout(deviceId, half.id);
  }
  return { full: full.id, half: half.id };
}

describe('the device_view_links migration', () => {
  it('adds the device_view_links table', async () => {
    const api = await harness();

    const rows = await api.deps.db.all<{ name: string }>(
      sql`SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name`,
    );

    expect(rows.map((row) => row.name)).toContain('device_view_links');
  });

  it('deletes a Device\u2019s view links when the Device is removed', async () => {
    const api = await harness();
    await api.viewLinks.mint('dev');
    expect(await api.viewLinks.list('dev')).toHaveLength(1);

    await removeDevice(api.deps.db, 'dev');

    expect(await api.viewLinks.list('dev')).toHaveLength(0);
  });
});

describe('minting a view link', () => {
  it('returns the plaintext token once and stores only its hash', async () => {
    const api = await harness();

    const minted = await api.viewLinks.mint('dev');
    const links = await api.viewLinks.list('dev');

    expect(minted.token).not.toBe('');
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      id: minted.id,
      deviceId: 'dev',
      tokenHash: hashToken(minted.token),
      lastUsedAt: null,
    });
    // The plaintext token itself is nowhere in the stored row.
    expect(Object.values(links[0]!)).not.toContain(minted.token);
  });

  it('mints an independent link for each call', async () => {
    const api = await harness();

    const first = await api.viewLinks.mint('dev');
    const second = await api.viewLinks.mint('dev');

    expect(first.id).not.toBe(second.id);
    expect(first.token).not.toBe(second.token);
    expect(await api.viewLinks.list('dev')).toHaveLength(2);
  });

  it('lists every Device\u2019s links in one call, grouped by Device, oldest first', async () => {
    const api = await harness();
    await api.seedDevice({ id: 'other', token: 'other-token' });

    // Two links for one Device, one for another, and a Device with none.
    const first = await api.viewLinks.mint('dev');
    api.clock.advance(60_000);
    const second = await api.viewLinks.mint('dev');
    const other = await api.viewLinks.mint('other');

    const byDevice = await listAllViewLinks(api.deps.db);

    expect(byDevice.has('no-links')).toBe(false);
    expect(byDevice.get('dev')!.map((link) => link.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(byDevice.get('other')!.map((link) => link.id)).toEqual([other.id]);
  });
});

describe('GET /api/v1/view/frame', () => {
  it("serves the Device's current layout as a full gray2 frame with its headers and ETag", async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');

    const frame = await api.view(token).getFrame();

    expect(frame.status).toBe(200);
    expect(frame.headers.get('x-paperboy-format')).toBe('gray2');
    expect(frame.headers.get('x-paperboy-refresh')).toBe('full');
    expect(frame.headers.get('x-paperboy-next')).toBe('60');
    expect(frame.body).toHaveLength(96_000);
    expect(frame.gray2).toHaveLength(PANEL_WIDTH * PANEL_HEIGHT);
    // The ETag is the Device's own: the view renders the same inputs.
    const device = await api.device().getFrame();
    expect(frame.etag).toBe(device.etag);
    expect(frame.gray2).toEqual(device.gray2);
  });

  it('answers a matching If-None-Match with a bare 304', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');

    const first = await api.view(token).getFrame();
    const again = await api.view(token).getFrame({ ifNoneMatch: first.etag! });

    expect(again.status).toBe(304);
    expect(again.etag).toBe(first.etag);
    expect(again.body).toHaveLength(0);
    expect(again.headers.get('x-paperboy-next')).toBe('60');
  });

  it('records when the link was last used', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');
    expect((await api.viewLinks.list('dev'))[0]!.lastUsedAt).toBeNull();

    await api.view(token).getFrame();

    expect((await api.viewLinks.list('dev'))[0]!.lastUsedAt).toEqual(
      api.clock.now(),
    );
  });
});

describe('POST /api/v1/view/button', () => {
  it('changes the Device exactly like POST /api/v1/button and returns the new frame', async () => {
    const api = await harness();
    // A second Device with the same layouts, pressed through the real endpoint.
    const other = await api.seedDevice({ id: 'other', token: 'other-token' });
    const { half } = await twoLayouts(api, ['dev', other.id]);

    const { token } = await api.viewLinks.mint('dev');
    const viaView = await api.view(token).pressButton('next');
    const viaDevice = await api.device({ token: 'other-token' }).pressButton('next');

    expect(viaView.status).toBe(200);
    expect(viaView.format).toBe('gray2');
    expect(viaView.refresh).toBe('full');
    expect(viaView.etag).toBe(viaDevice.etag);
    expect(viaView.gray2).toEqual(viaDevice.gray2);
    expect((await api.deviceRecord(api.devToken))!.activeLayoutId).toBe(half);
    expect((await api.deviceRecord('other-token'))!.activeLayoutId).toBe(half);
  });

  it('toggles the Device between cycling and pinned', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');

    const toggled = await api.view(token).pressButton('mode');

    expect(toggled.status).toBe(200);
    expect(toggled.refresh).toBe('full');
    expect((await api.deviceRecord(api.devToken))!.mode).toBe('cycling');
  });

  it('rejects a body that names no server-side key', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');

    const response = await api.request('/api/v1/view/button', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ key: 'reset' }),
    });

    expect(response.status).toBe(400);
  });
});

describe('a view leaves the Device\u2019s own state alone', () => {
  it('a view poll and a view key press change nothing the Device relies on', async () => {
    const api = await harness();

    // Give the Device real state: a stored frame, a poll time, a status report
    // and a pending force-full request the hardware has not collected yet.
    const layout = await api.seedLayout({
      id: 'work',
      name: 'Work',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    await api.dashboard.addLayout('dev', layout.id);
    await api.device().getFrame();
    await api.device().reportStatus(STATUS);
    await api.dashboard.forceFull('dev');

    const before = (await api.deviceRecord(api.devToken))!;
    const framesBefore = await api.deps.db.select().from(frames);
    expect(before.forceFull).toBe(true);
    expect(before.lastStatus).not.toBeNull();
    expect(framesBefore).toHaveLength(1);

    const { token } = await api.viewLinks.mint('dev');
    await api.view(token).getFrame();
    await api.view(token).pressButton('next');
    await api.view(token).pressButton('mode');

    const after = (await api.deviceRecord(api.devToken))!;
    const framesAfter = await api.deps.db.select().from(frames);

    // The stored frame row is byte-for-byte the same.
    expect(framesAfter).toEqual(framesBefore);
    expect(after.lastSeenAt).toEqual(before.lastSeenAt);
    expect(after.nextPollSeconds).toBe(before.nextPollSeconds);
    expect(after.lastStatus).toEqual(before.lastStatus);
    expect(after.lastStatusAt).toEqual(before.lastStatusAt);
    expect(after.forceFull).toBe(true);
    // The press did change what it is supposed to: the Device's mode.
    expect(after.mode).not.toBe(before.mode);
  });
});

describe('view-link authentication', () => {
  it('rejects a request with no bearer token', async () => {
    const api = await harness();

    const frame = await api.request('/api/v1/view/frame');
    const button = await api.request('/api/v1/view/button', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'next' }),
    });

    expect(frame.status).toBe(401);
    expect(button.status).toBe(401);
  });

  it('rejects an unknown view token', async () => {
    const api = await harness();

    expect((await api.view('a-forged-token').getFrame()).status).toBe(401);
    expect((await api.view('a-forged-token').pressButton('next')).status).toBe(
      401,
    );
  });

  it('rejects a revoked view token', async () => {
    const api = await harness();
    const { id, token } = await api.viewLinks.mint('dev');
    expect((await api.view(token).getFrame()).status).toBe(200);

    expect(await api.viewLinks.revoke(id)).toBe(true);

    expect((await api.view(token).getFrame()).status).toBe(401);
    expect((await api.view(token).pressButton('next')).status).toBe(401);
  });

  it("rejects a view token once its Device is removed", async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');

    await api.dashboard.remove('dev');

    expect((await api.view(token).getFrame()).status).toBe(401);
    expect((await api.view(token).pressButton('next')).status).toBe(401);
  });

  it('refuses a Device token at the view endpoints', async () => {
    const api = await harness();

    expect((await api.view(api.devToken).getFrame()).status).toBe(401);
    expect((await api.view(api.devToken).pressButton('next')).status).toBe(401);
  });

  it('refuses a view token at the device endpoints', async () => {
    const api = await harness();
    const { token } = await api.viewLinks.mint('dev');

    expect((await api.device({ token }).getFrame()).status).toBe(401);
    expect((await api.device({ token }).pressButton('next')).status).toBe(401);
  });
});
