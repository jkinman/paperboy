/**
 * Managing a device's own layout list (#115): reorder, dwell overrides and
 * removal.
 *
 * The seam is the device harness: the owner changes the device's list, then the
 * test acts as the device — polling frames, pressing next and advancing fake
 * time — and observes which layout is shown and how the stored state changed.
 */

import { PANEL_WIDTH } from 'protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { EVERY_DAY } from '../src/quiet-hours';
import { createApiHarness, type ApiHarness } from './api-harness';
import {
  deviceWithThreeLayouts,
  helloWidgets,
  threeLayouts,
} from './device-layout-fixtures';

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

async function shownLayout(api: ApiHarness): Promise<string | null> {
  await api.device().getFrame();
  return (await api.lastFrame(api.devToken))?.layoutId ?? null;
}

describe('editing a device layout dwell', () => {
  it('honours a saved override while cycling', async () => {
    const api = await harness();
    const { a, b } = await threeLayouts(api);
    await api.dashboard.addLayout('dev', a.id);
    await api.dashboard.addLayout('dev', b.id);
    await api.dashboard.setMode('dev', 'cycling');

    expect(await api.dashboard.setLayoutDwell('dev', a.id, 30)).toBe(true);
    const entries = await api.dashboard.deviceLayouts('dev');
    expect(entries.find((entry) => entry.layoutId === a.id)).toMatchObject({
      dwellSeconds: 30,
      dwellOverride: 30,
    });
    expect(entries.find((entry) => entry.layoutId === b.id)).toMatchObject({
      dwellSeconds: 300,
      dwellOverride: null,
    });

    expect(await shownLayout(api)).toBe(a.id);
    api.clock.advance(29_000);
    expect(await shownLayout(api)).toBe(a.id);
    api.clock.advance(2_000);
    expect(await shownLayout(api)).toBe(b.id);
    expect((await api.deviceRecord(api.devToken))?.mode).toBe('cycling');
  });

  it('clears an override back to the five-minute default', async () => {
    const api = await harness();
    const { a, b } = await threeLayouts(api);
    await api.dashboard.addLayout('dev', a.id);
    await api.dashboard.addLayout('dev', b.id);
    await api.dashboard.setMode('dev', 'cycling');
    await api.dashboard.setLayoutDwell('dev', a.id, 30);

    expect(await api.dashboard.setLayoutDwell('dev', a.id, null)).toBe(true);
    const entry = (await api.dashboard.deviceLayouts('dev')).find(
      (candidate) => candidate.layoutId === a.id,
    );
    expect(entry).toMatchObject({ dwellSeconds: 300, dwellOverride: null });

    expect(await shownLayout(api)).toBe(a.id);
    api.clock.advance(299_000);
    expect(await shownLayout(api)).toBe(a.id);
    api.clock.advance(2_000);
    expect(await shownLayout(api)).toBe(b.id);
  });

  it('does not edit a layout that is not on the device', async () => {
    const api = await harness();
    const { a, b } = await threeLayouts(api);
    await api.dashboard.addLayout('dev', a.id);

    expect(await api.dashboard.setLayoutDwell('dev', b.id, 45)).toBe(false);
  });
});

describe('removing a layout from a device', () => {
  it('falls back to the first remaining layout and restarts its dwell when removing the current one', async () => {
    const api = await harness();
    const { a, b, c } = await deviceWithThreeLayouts(api);
    api.clock.advance(60_000);

    expect(await api.dashboard.removeLayout('dev', a.id)).toBe(true);

    const remaining = await api.dashboard.deviceLayouts('dev');
    expect(remaining.map((entry) => entry.layoutId)).toEqual([b.id, c.id]);
    expect(remaining.map((entry) => entry.position)).toEqual([0, 1]);
    const device = await api.deviceRecord(api.devToken);
    expect(device?.activeLayoutId).toBe(b.id);
    expect(device?.dwellStartedAt).toEqual(api.clock.now());
    expect(device?.mode).toBe('pinned');
    expect(await shownLayout(api)).toBe(b.id);
  });

  it('resets from the layout currently shown while cycling, not merely the stored anchor', async () => {
    const api = await harness();
    const { a, b, c } = await deviceWithThreeLayouts(api);
    await api.dashboard.setLayoutDwell('dev', a.id, 30);
    await api.dashboard.setMode('dev', 'cycling');

    expect(await shownLayout(api)).toBe(a.id);
    api.clock.advance(35_000);
    // Cycling has moved on to Beta; the stored anchor is still Alpha.
    expect(await shownLayout(api)).toBe(b.id);
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe(a.id);

    expect(await api.dashboard.removeLayout('dev', b.id)).toBe(true);
    const device = await api.deviceRecord(api.devToken);
    expect(device?.activeLayoutId).toBe(a.id);
    expect(device?.dwellStartedAt).toEqual(api.clock.now());
    expect(device?.mode).toBe('cycling');
    expect(await shownLayout(api)).toBe(a.id);

    // Alpha's 30 s dwell restarted at removal: it stays up nearly a full dwell,
    // then advances to Gamma.
    api.clock.advance(29_000);
    expect(await shownLayout(api)).toBe(a.id);
    api.clock.advance(2_000);
    expect(await shownLayout(api)).toBe(c.id);
  });

  it('leaves the current layout and dwell alone when removing another layout', async () => {
    const api = await harness();
    const { a, b, c } = await deviceWithThreeLayouts(api);
    await api.dashboard.setLayoutDwell('dev', a.id, 30);
    await api.dashboard.setMode('dev', 'cycling');
    const anchorTime = (await api.deviceRecord(api.devToken))!.dwellStartedAt;
    expect(await shownLayout(api)).toBe(a.id);

    api.clock.advance(10_000);
    expect(await api.dashboard.removeLayout('dev', b.id)).toBe(true);

    const device = await api.deviceRecord(api.devToken);
    expect(device?.activeLayoutId).toBe(a.id);
    expect(device?.dwellStartedAt).toEqual(anchorTime);
    expect(device?.mode).toBe('cycling');
    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.layoutId),
    ).toEqual([a.id, c.id]);

    // The original dwell was not restarted: 21 s later Alpha's 30 s is over.
    api.clock.advance(21_000);
    expect(await shownLayout(api)).toBe(c.id);
  });

  it('keeps the current layout and its remaining dwell when removing the stored cycling anchor', async () => {
    const api = await harness();
    const { a, b, c } = await deviceWithThreeLayouts(api);
    await api.dashboard.setLayoutDwell('dev', b.id, 30);
    await api.dashboard.setMode('dev', 'cycling');

    expect(await shownLayout(api)).toBe(a.id);
    api.clock.advance(305_000);
    // Alpha (300 s) has elapsed and Beta is 5 s into its 30 s dwell; the stored
    // anchor is still Alpha.
    expect(await shownLayout(api)).toBe(b.id);
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe(a.id);

    expect(await api.dashboard.removeLayout('dev', a.id)).toBe(true);
    const device = await api.deviceRecord(api.devToken);
    expect(device?.activeLayoutId).toBe(b.id);
    expect(device?.dwellStartedAt).toEqual(
      new Date('2026-01-01T00:05:00.000Z'),
    );
    expect(device?.mode).toBe('cycling');
    expect(await shownLayout(api)).toBe(b.id);

    // The remaining 25 s of Beta's dwell are preserved, then Gamma follows.
    api.clock.advance(24_000);
    expect(await shownLayout(api)).toBe(b.id);
    api.clock.advance(2_000);
    expect(await shownLayout(api)).toBe(c.id);
  });

  it('leaves the device on Hello when the last layout is removed, keeping its mode', async () => {
    const api = await harness();
    const { a } = await threeLayouts(api);
    await api.dashboard.addLayout('dev', a.id);
    await api.dashboard.setMode('dev', 'cycling');

    expect(await api.dashboard.removeLayout('dev', a.id)).toBe(true);

    expect(await api.dashboard.deviceLayouts('dev')).toEqual([]);
    const device = await api.deviceRecord(api.devToken);
    expect(device?.activeLayoutId).toBeNull();
    expect(device?.dwellStartedAt).toBeNull();
    expect(device?.mode).toBe('cycling');
    expect(await shownLayout(api)).toBe('hello');
  });

  it('does not remove a layout that is not on the device', async () => {
    const api = await harness();
    const { a, b } = await threeLayouts(api);
    await api.dashboard.addLayout('dev', a.id);

    expect(await api.dashboard.removeLayout('dev', b.id)).toBe(false);
    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.layoutId),
    ).toEqual([a.id]);
  });

  it('does not disturb quiet hours when removing the current layout', async () => {
    const api = await harness({ now: '2026-01-05T22:30:00.000Z' });
    const { a, b } = await threeLayouts(api);
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night',
      widgets: helloWidgets(PANEL_WIDTH / 2, PANEL_WIDTH / 2),
    });
    await api.dashboard.addLayout('dev', a.id);
    await api.dashboard.addLayout('dev', b.id);
    await api.dashboard.setMode('dev', 'cycling');
    await api.settings.createQuietHours({
      name: 'Bedtime',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    expect(await shownLayout(api)).toBe('night');
    expect(await api.dashboard.removeLayout('dev', a.id)).toBe(true);

    expect(await api.settings.listQuietHours()).toHaveLength(1);
    expect(await shownLayout(api)).toBe('night');
    expect((await api.deviceRecord(api.devToken))?.mode).toBe('cycling');
    expect((await api.deviceRecord(api.devToken))?.activeLayoutId).toBe(b.id);

    api.clock.set('2026-01-06T07:00:30.000Z');
    expect(await shownLayout(api)).toBe(b.id);
  });
});

describe('reordering a device layout list', () => {
  it('changes the order and next/wrap follow it', async () => {
    const api = await harness();
    const { a, b, c } = await deviceWithThreeLayouts(api);

    expect(await api.dashboard.reorderLayouts('dev', [b.id, c.id, a.id])).toBe(
      true,
    );
    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.layoutId),
    ).toEqual([b.id, c.id, a.id]);
    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.position),
    ).toEqual([0, 1, 2]);

    // The device is still anchored on Alpha, now last. Next wraps to Beta.
    expect(await shownLayout(api)).toBe(a.id);
    await api.device().pressButton('next');
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe(b.id);
    await api.device().pressButton('next');
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe(c.id);
    await api.device().pressButton('next');
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe(a.id);
    await api.device().pressButton('next');
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe(b.id);
  });

  it('cycling follows the reordered list and wraps', async () => {
    const api = await harness();
    const { a, b, c } = await deviceWithThreeLayouts(api);
    await api.dashboard.setMode('dev', 'cycling');
    expect(await api.dashboard.reorderLayouts('dev', [b.id, c.id, a.id])).toBe(
      true,
    );

    expect(await shownLayout(api)).toBe(a.id);
    api.clock.advance(5 * 60 * 1000);
    expect(await shownLayout(api)).toBe(b.id);
    api.clock.advance(5 * 60 * 1000);
    expect(await shownLayout(api)).toBe(c.id);
    api.clock.advance(5 * 60 * 1000);
    expect(await shownLayout(api)).toBe(a.id);
    expect((await api.deviceRecord(api.devToken))?.mode).toBe('cycling');
  });

  it('refuses an order that is not the device list', async () => {
    const api = await harness();
    const { a, b, c } = await deviceWithThreeLayouts(api);
    const originalOrder = [a.id, b.id, c.id];

    expect(await api.dashboard.reorderLayouts('dev', [a.id, b.id])).toBe(false);
    expect(
      await api.dashboard.reorderLayouts('dev', [a.id, a.id, b.id]),
    ).toBe(false);
    expect(
      await api.dashboard.reorderLayouts('dev', [a.id, b.id, 'missing']),
    ).toBe(false);
    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.layoutId),
    ).toEqual(originalOrder);
  });
});
