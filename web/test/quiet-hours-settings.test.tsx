import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ApiDeps } from '../src/api/deps';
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

import { saveSettingsAction } from '../app/settings/actions';
import DashboardHome from '../app/dashboard/page';
import SettingsPage from '../app/settings/page';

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

function settingsForm(overrides: Record<string, string> = {}): FormData {
  const form = new FormData();
  form.set('timezone', 'UTC');
  form.set('units', 'metric');
  form.set('weatherLocationName', '');
  form.set('budgets', '');
  form.set('quietHoursStart', '22:00');
  form.set('quietHoursEnd', '07:00');
  for (const [key, value] of Object.entries(overrides)) {
    form.set(key, value);
  }
  return form;
}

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

function mainContent(html: string): string {
  const match = /<main[^>]*>([\s\S]*)<\/main>/.exec(html);
  return match?.[1] ?? '';
}

describe('quiet hours on Settings', () => {
  it('saves one toggle with a start and an end through the Settings action', async () => {
    const api = await harness({ now: '2026-01-05T09:00:00.000Z' });
    runtime.deps = api.deps;

    const form = settingsForm({ quietHoursEnabled: 'on' });
    const result = await saveSettingsAction({ ok: 'idle' }, form);

    expect(result.ok).toBe(true);
    expect((await api.settings.read()).quietHours).toEqual({
      enabled: true,
      startMinute: 22 * 60,
      endMinute: 7 * 60,
    });
  });

  it('stores quiet hours off when the toggle is unchecked', async () => {
    const api = await harness({ now: '2026-01-05T09:00:00.000Z' });
    runtime.deps = api.deps;
    await api.settings.write({
      quietHours: { enabled: true, startMinute: 23 * 60, endMinute: 6 * 60 },
    });

    const result = await saveSettingsAction(
      { ok: 'idle' },
      settingsForm({ quietHoursStart: '23:00', quietHoursEnd: '06:00' }),
    );

    expect(result.ok).toBe(true);
    expect((await api.settings.read()).quietHours).toEqual({
      enabled: false,
      startMinute: 23 * 60,
      endMinute: 6 * 60,
    });
  });

  it('refuses a malformed quiet-hours time instead of storing it', async () => {
    const api = await harness({ now: '2026-01-05T09:00:00.000Z' });
    runtime.deps = api.deps;

    const result = await saveSettingsAction(
      { ok: 'idle' },
      settingsForm({ quietHoursStart: '7pm' }),
    );

    expect(result.ok).toBe(false);
    if (result.ok === 'idle') {
      throw new Error('the action must report a result');
    }
    expect(result.message).toMatch(/quiet hours/i);
    expect((await api.settings.read()).quietHours.enabled).toBe(false);
  });

  it('takes effect on the device next poll once saved', async () => {
    const api = await harness({ now: '2026-01-05T23:00:00.000Z' });
    runtime.deps = api.deps;

    await saveSettingsAction(
      { ok: 'idle' },
      settingsForm({ quietHoursEnabled: 'on' }),
    );

    const frame = await api.device().getFrame();
    expect(frame.next).toBe(8 * 60 * 60);
  });

  it('renders one quiet-hours toggle with start and end times on the Settings page', async () => {
    const api = await harness({ now: '2026-01-05T09:00:00.000Z' });

    const html = await renderPage(api, SettingsPage);
    const content = mainContent(html);

    expect(html).toContain('Display settings');
    expect(content).toContain('Quiet hours');
    expect(content).toContain('name="quietHoursEnabled"');
    expect(content).toContain('name="quietHoursStart"');
    expect(content).toContain('name="quietHoursEnd"');
    expect(content).toContain('value="22:00"');
    expect(content).toContain('value="07:00"');
    expect(content).not.toMatch(/night layout/i);
    expect(content).not.toContain('Add quiet hours');
  });

  it('does not link the retired Rotations or Schedules screens from the dashboard', () => {
    const html = renderToStaticMarkup(
      DashboardHome() as React.ReactElement,
    ).replace(/<!-- -->/g, '');

    expect(html).toContain('href="/devices"');
    expect(html).toContain('href="/layouts"');
    expect(html).not.toContain('/rotations');
    expect(html).not.toContain('/schedules');
    expect(html).not.toMatch(/rotations|schedules/i);
  });
});
