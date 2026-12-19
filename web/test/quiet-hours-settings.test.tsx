/**
 * Quiet hours on Settings (ticket #113, web/SPEC.md → Dashboard screens →
 * Settings).
 *
 * The seams are the Settings-facing quiet-hours surface in the API harness,
 * the rendered dashboard pages, and a device polling the frame endpoint. The
 * test creates, lists and removes windows as the Settings screen does, checks
 * that the Schedules page no longer shows them, and checks the night-layout
 * overlay still sleeps until the window ends and resumes the device's layout and
 * mode.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ApiDeps } from '../src/api/deps';
import type { StoredWidgetInstance } from '../src/layouts/types';
import { EVERY_DAY, WEEKDAYS } from '../src/schedule';
import { createApiHarness, type ApiHarness } from './api-harness';

const runtime = vi.hoisted(() => ({ deps: null as ApiDeps | null }));

vi.mock('../src/auth/actions', () => ({
  signOutAction: async () => {},
}));
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

vi.mock('../src/api/runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/api/runtime')>();
  return {
    ...actual,
    runtimeDeps: async () => {
      if (runtime.deps === null) {
        throw new Error('no test harness attached to runtimeDeps');
      }
      return runtime.deps;
    },
  };
});

import {
  createQuietHoursAction,
  removeQuietHoursAction,
} from '../app/settings/actions';
import SettingsPage from '../app/settings/page';
import SchedulesPage from '../app/schedules/page';

const open: ApiHarness[] = [];

async function harness(
  options?: Parameters<typeof createApiHarness>[0],
): Promise<ApiHarness> {
  const api = await createApiHarness(options);
  open.push(api);
  return api;
}

afterEach(async () => {
  runtime.deps = null;
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

/** A stored layout of the hello widget in a box. */
function helloWidgets(x: number, w: number): StoredWidgetInstance[] {
  return [{ id: 'hello', type: 'hello', box: { x, y: 0, w, h: PANEL_HEIGHT } }];
}

/** Renders one dashboard page against a harness's database. */
async function renderPage(
  api: ApiHarness,
  page: () => Promise<unknown>,
): Promise<string> {
  runtime.deps = api.deps;
  const element = await page();
  return renderToStaticMarkup(element as React.ReactNode).replace(
    /<!-- -->/g,
    '',
  );
}

/** The layout id of the last frame the device's poll rendered, or null. */
async function shownLayout(api: ApiHarness): Promise<string | null> {
  const frame = await api.lastFrame(api.devToken);
  return frame?.layoutId ?? null;
}

/** Just the page's main content, without the dashboard nav links. */
function mainContent(html: string): string {
  const match = /<main[^>]*>([\s\S]*)<\/main>/.exec(html);
  return match?.[1] ?? '';
}

describe('quiet hours on Settings', () => {
  it('creates, lists and removes quiet hours through the Settings surface', async () => {
    const api = await harness({ now: '2026-01-05T09:00:00.000Z' });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night layout',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });

    const created = await api.settings.createQuietHours({
      name: 'Bedtime',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });
    expect(created.layoutName).toBe('Night layout');

    const listed = await api.settings.listQuietHours();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.id).toBe(created.id);
    expect(listed[0]?.name).toBe('Bedtime');
    expect(listed[0]?.layoutName).toBe('Night layout');
    expect(listed[0]?.days).toBe(EVERY_DAY);
    expect(listed[0]?.startMinute).toBe(22 * 60);
    expect(listed[0]?.endMinute).toBe(7 * 60);

    expect(await api.settings.removeQuietHours(created.id)).toBe(true);
    expect(await api.settings.listQuietHours()).toEqual([]);
    expect(await api.settings.removeQuietHours(created.id)).toBe(false);
  });

  it('parses the quiet-hours form and removes windows through the Settings actions', async () => {
    const api = await harness({ now: '2026-01-05T09:00:00.000Z' });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night layout',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    runtime.deps = api.deps;

    const form = new FormData();
    form.set('name', 'Bedtime');
    form.set('layoutId', night.id);
    form.set('startMinute', '22:00');
    form.set('endMinute', '07:00');
    for (let day = 0; day < 7; day += 1) {
      form.append('days', String(day));
    }
    await createQuietHoursAction(form);

    const listed = await api.settings.listQuietHours();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({
      name: 'Bedtime',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    // A window with no days or no layout is ignored.
    const invalid = new FormData();
    invalid.set('layoutId', '');
    invalid.set('startMinute', '22:00');
    invalid.set('endMinute', '07:00');
    await createQuietHoursAction(invalid);
    expect(await api.settings.listQuietHours()).toHaveLength(1);

    await removeQuietHoursAction(listed[0]!.id);
    expect(await api.settings.listQuietHours()).toEqual([]);
  });

  it('renders quiet-hours management on the Settings page', async () => {
    const api = await harness({ now: '2026-01-05T09:00:00.000Z' });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night layout',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    await api.settings.createQuietHours({
      name: 'Bedtime',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    const html = await renderPage(api, SettingsPage);

    expect(html).toContain('Display settings');
    expect(html).toContain('New quiet hours');
    expect(html).toContain('Night layout');
    expect(html).toContain('Add quiet hours');
    expect(html).toContain('Bedtime');
    expect(html).toContain('Every day 22:00–07:00 → Night layout');
    expect(html).toContain('Remove');
    expect(mainContent(html)).not.toMatch(/rotation/i);
  });

  it('keeps quiet hours off the Schedules page while schedule rules remain', async () => {
    const api = await harness({ now: '2026-01-05T09:00:00.000Z' });
    const work = await api.seedLayout({
      id: 'work',
      name: 'Work layout',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night layout',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    const rotation = await api.dashboard.rotations.create('Work', [work.id]);
    await api.dashboard.schedules.create({
      name: 'Weekdays',
      rotationId: rotation.id,
      days: WEEKDAYS,
      startMinute: 8 * 60,
      endMinute: 18 * 60,
    });
    await api.settings.createQuietHours({
      name: 'Bedtime',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    const html = await renderPage(api, SchedulesPage);

    expect(html).toContain('New schedule');
    expect(html).toContain('Weekdays');
    expect(html).toContain('Work');
    expect(html).toContain('Mon, Tue, Wed, Thu, Fri 08:00–18:00 → Work');
    expect(html).not.toMatch(/quiet/i);
    expect(html).not.toContain('Bedtime');
    expect(html).not.toContain('Night layout');
  });

  it('overlays the night layout, sleeps until quiet hours end and resumes the device layout and mode', async () => {
    const api = await harness({ now: '2026-01-05T22:30:00.000Z' });
    const work = await api.seedLayout({
      id: 'work1',
      name: 'Work 1',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    const night = await api.seedLayout({
      id: 'night',
      name: 'Night layout',
      widgets: helloWidgets(0, PANEL_WIDTH),
    });
    const rotation = await api.dashboard.rotations.create('Work', [work.id]);
    await api.dashboard.setRotation('dev', rotation.id);
    await api.dashboard.setLayout('dev', work.id);
    await api.dashboard.setMode('dev', 'cycling');
    await api.settings.createQuietHours({
      name: 'Bedtime',
      layoutId: night.id,
      days: EVERY_DAY,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });

    // 22:30 to 07:00: the whole quiet-hours sleep, in seconds.
    const untilDawn = 8 * 60 * 60 + 30 * 60;

    const quiet = await api.device().getFrame();
    expect(quiet.status).toBe(200);
    expect(await shownLayout(api)).toBe('night');
    expect(quiet.next).toBe(untilDawn);
    // The overlay leaves the device's stored layout and mode untouched.
    const during = await api.deviceRecord(api.devToken);
    expect(during?.activeLayoutId).toBe(work.id);
    expect(during?.mode).toBe('cycling');

    api.clock.set('2026-01-06T07:00:30.000Z');
    const after = await api.device().getFrame();
    expect(after.status).toBe(200);
    expect(await shownLayout(api)).toBe('work1');
    const resumed = await api.deviceRecord(api.devToken);
    expect(resumed?.activeLayoutId).toBe(work.id);
    expect(resumed?.mode).toBe('cycling');
  });
});
