/**
 * The Devices card's layout management controls and server actions (#115).
 *
 * The seams are the card's rendered controls and the server actions its forms
 * post: the actions run against the real device layout store and database
 * through the harness, then the test checks the device's list/state and polls
 * as the device.
 */

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ApiDeps } from '../src/api/deps';
import type { StoredWidgetInstance } from '../src/layouts/types';
import { createApiHarness, type ApiHarness } from './api-harness';

const runtime = vi.hoisted(() => ({ deps: null as ApiDeps | null }));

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

import { DeviceControls } from '../app/devices/device-controls';
import {
  moveLayoutAction,
  removeLayoutAction,
  setLayoutDwellAction,
} from '../app/devices/device-controls-actions';
import type { DeviceSummary } from '../src/dashboard/devices';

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

function helloWidgets(x: number, w: number): StoredWidgetInstance[] {
  return [{ id: 'hello', type: 'hello', box: { x, y: 0, w, h: PANEL_HEIGHT } }];
}

async function threeLayouts(api: ApiHarness) {
  const a = await api.seedLayout({
    id: 'a',
    name: 'Alpha',
    widgets: helloWidgets(0, PANEL_WIDTH),
  });
  const b = await api.seedLayout({
    id: 'b',
    name: 'Beta',
    widgets: helloWidgets(PANEL_WIDTH / 2, PANEL_WIDTH / 2),
  });
  const c = await api.seedLayout({
    id: 'c',
    name: 'Gamma',
    widgets: helloWidgets(0, PANEL_WIDTH / 2),
  });
  return { a, b, c };
}

async function deviceWithThreeLayouts(api: ApiHarness) {
  const layouts = await threeLayouts(api);
  await api.dashboard.addLayout('dev', layouts.a.id);
  await api.dashboard.addLayout('dev', layouts.b.id);
  await api.dashboard.addLayout('dev', layouts.c.id);
  return layouts;
}

function dwellForm(raw: string): FormData {
  const form = new FormData();
  form.set('dwellSeconds', raw);
  return form;
}

function summary(overrides: Partial<DeviceSummary> = {}): DeviceSummary {
  return {
    id: 'dev',
    name: 'Desk',
    hwId: 'dev',
    kind: 'hardware',
    kindLabel: null,
    showsHardwareTelemetry: true,
    emulatorHref: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    lastSeenAt: null,
    nextPollSeconds: 60,
    mode: 'pinned',
    activeLayoutId: null,
    layouts: [],
    badge: true,
    status: null,
    lastStatusAt: null,
    online: false,
    thumbnail: null,
    ...overrides,
  };
}

describe('Devices card layout actions', () => {
  it('reorders a device layout up and down, ignoring moves past the ends', async () => {
    const api = await harness();
    const { a, b, c } = await deviceWithThreeLayouts(api);
    runtime.deps = api.deps;

    await moveLayoutAction('dev', c.id, 'up');
    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.layoutId),
    ).toEqual([a.id, c.id, b.id]);

    await moveLayoutAction('dev', c.id, 'up');
    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.layoutId),
    ).toEqual([c.id, a.id, b.id]);

    await moveLayoutAction('dev', c.id, 'down');
    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.layoutId),
    ).toEqual([a.id, c.id, b.id]);

    await moveLayoutAction('dev', a.id, 'up');
    await moveLayoutAction('dev', b.id, 'down');
    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.layoutId),
    ).toEqual([a.id, c.id, b.id]);
    expect((await api.deviceRecord(api.devToken))?.mode).toBe('pinned');
  });

  it('saves and clears a dwell override from the form', async () => {
    const api = await harness();
    const { a } = await threeLayouts(api);
    await api.dashboard.addLayout('dev', a.id);
    runtime.deps = api.deps;

    await setLayoutDwellAction('dev', a.id, dwellForm('45'));
    expect(
      (await api.dashboard.deviceLayouts('dev')).find(
        (entry) => entry.layoutId === a.id,
      ),
    ).toMatchObject({ dwellSeconds: 45, dwellOverride: 45 });

    await setLayoutDwellAction('dev', a.id, dwellForm(''));
    expect(
      (await api.dashboard.deviceLayouts('dev')).find(
        (entry) => entry.layoutId === a.id,
      ),
    ).toMatchObject({ dwellSeconds: 300, dwellOverride: null });
  });

  it('removes the current layout, falling back to the first remaining and restarting its dwell', async () => {
    const api = await harness();
    const { a, b, c } = await deviceWithThreeLayouts(api);
    runtime.deps = api.deps;
    api.clock.advance(60_000);

    await removeLayoutAction('dev', a.id);

    expect(
      (await api.dashboard.deviceLayouts('dev')).map((entry) => entry.layoutId),
    ).toEqual([b.id, c.id]);
    const device = await api.deviceRecord(api.devToken);
    expect(device?.activeLayoutId).toBe(b.id);
    expect(device?.dwellStartedAt).toEqual(api.clock.now());
    expect(device?.mode).toBe('pinned');
    await api.device().getFrame();
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe(b.id);
  });

  it('removes another layout without touching the current layout or dwell', async () => {
    const api = await harness();
    const { a, b } = await deviceWithThreeLayouts(api);
    await api.dashboard.setLayoutDwell('dev', a.id, 30);
    await api.dashboard.setMode('dev', 'cycling');
    const before = await api.deviceRecord(api.devToken);
    runtime.deps = api.deps;
    api.clock.advance(10_000);

    await removeLayoutAction('dev', b.id);

    const after = await api.deviceRecord(api.devToken);
    expect(after?.activeLayoutId).toBe(a.id);
    expect(after?.dwellStartedAt).toEqual(before?.dwellStartedAt);
    expect(after?.mode).toBe('cycling');
  });

  it('removes the last layout, leaving the device on Hello with its mode unchanged', async () => {
    const api = await harness();
    const { a } = await threeLayouts(api);
    await api.dashboard.addLayout('dev', a.id);
    await api.dashboard.setMode('dev', 'cycling');
    runtime.deps = api.deps;

    await removeLayoutAction('dev', a.id);

    expect(await api.dashboard.deviceLayouts('dev')).toEqual([]);
    const device = await api.deviceRecord(api.devToken);
    expect(device?.activeLayoutId).toBeNull();
    expect(device?.dwellStartedAt).toBeNull();
    expect(device?.mode).toBe('cycling');
    await api.device().getFrame();
    expect((await api.lastFrame(api.devToken))?.layoutId).toBe('hello');
  });
});

describe('Devices card layout controls', () => {
  it('renders reorder, dwell and remove controls on each layout row', () => {
    const html = renderToStaticMarkup(
      <DeviceControls
        device={summary({
          activeLayoutId: 'work',
          layouts: [
            {
              layoutId: 'work',
              layoutName: 'Work',
              position: 0,
              dwellSeconds: 120,
              dwellOverride: 120,
            },
            {
              layoutId: 'home',
              layoutName: 'Home',
              position: 1,
              dwellSeconds: 300,
              dwellOverride: null,
            },
          ],
        })}
        layouts={[
          { id: 'work', name: 'Work' },
          { id: 'home', name: 'Home' },
        ]}
      />,
    );
    const plain = html.replace(/<!-- -->/g, '');

    expect(plain.match(/>Show now</g)).toHaveLength(2);
    expect(plain.match(/>Remove</g)).toHaveLength(2);
    expect(plain.match(/>Save</g)).toHaveLength(2);
    expect(plain.match(/name="dwellSeconds"/g)).toHaveLength(2);
    expect(plain.match(/placeholder="300"/g)).toHaveLength(2);
    expect(plain).toContain('Dwell (s)');
    expect(plain).toContain('value="120"');
    expect(plain).not.toContain('value="300"');
    expect(plain).toContain('120 s');
    expect(plain).toContain('Default');

    const button = (label: string) =>
      new RegExp(`<button[^>]*aria-label="${label}"[^>]*>`).exec(html)?.[0] ??
      '';
    const isDisabled = (label: string) =>
      /\sdisabled(?:=""|\s|>)/.test(button(label));
    expect(isDisabled('Move Work up')).toBe(true);
    expect(isDisabled('Move Work down')).toBe(false);
    expect(isDisabled('Move Home up')).toBe(false);
    expect(isDisabled('Move Home down')).toBe(true);
  });
});
