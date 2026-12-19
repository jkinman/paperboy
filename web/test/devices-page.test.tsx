/**
 * The Devices page's Browser display setup card (ticket #117, web/SPEC.md →
 * Dashboard screens → Devices).
 *
 * The seam is the server-rendered Devices page: the owner sees a primary
 * launch link to `/display` that opens in a new tab while the setup steps stay
 * condensed, and paired browser display rows gain no new link or action.
 */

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

import DevicesPage from '../app/devices/page';

const open: ApiHarness[] = [];

async function harness(): Promise<ApiHarness> {
  const api = await createApiHarness();
  open.push(api);
  return api;
}

afterEach(async () => {
  runtime.deps = null;
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

/** Renders the Devices page against a harness's database. */
async function renderDevices(api: ApiHarness): Promise<string> {
  runtime.deps = api.deps;
  const element = await DevicesPage();
  return renderToStaticMarkup(element as React.ReactNode).replace(
    /<!-- -->/g,
    '',
  );
}

/** The Browser display setup card's HTML. */
function browserDisplayCard(html: string): string {
  const match =
    /<h3[^>]*>Browser display<\/h3>[\s\S]*?<ol[\s\S]*?<\/ol>/.exec(html);
  return match?.[0] ?? '';
}

/** One row's HTML from the Paired devices section. */
function pairedDeviceRow(html: string, hwId: string): string {
  const paired = html.slice(html.indexOf('Paired devices'));
  const row = new RegExp(
    `<li>[\\s\\S]*?${hwId}[\\s\\S]*?<\\/li>`,
  ).exec(paired)?.[0];
  return row ?? '';
}

describe('Devices page: Browser display setup card', () => {
  it('launches /display in a new tab as a primary button with condensed steps', async () => {
    const api = await harness();
    const html = await renderDevices(api);
    const card = browserDisplayCard(html);

    expect(card).not.toBe('');
    expect(card).toContain('Browser display');
    expect(card).toMatch(
      /Run\s*(?:<code[^>]*>)?\/display(?:<\/code>)?\s*in a tablet browser as a desk display\. Opens in a new tab\./,
    );

    const link = /<a\b[^>]*href="\/display"[^>]*>Open browser display<\/a>/.exec(
      card,
    )?.[0];
    expect(link).toBeDefined();
    expect(link).toContain('target="_blank"');
    expect(link).toContain('rel="noopener noreferrer"');
    expect(link).toMatch(/class="[^"]*bg-primary[^"]*text-primary-foreground/);

    expect(card).toContain(
      'Tap Share, then Add to Home Screen, and open paperboy from the home screen.',
    );
    expect(card).toContain(
      'Type the pairing code shown on the Browser display into Pair a device above.',
    );
    expect(card).not.toContain('Open /display on the iPad');
    expect(card.match(/<li\b/g)).toHaveLength(2);
    expect(card).not.toMatch(/copy link|\bQR\b/i);
  });

  it('offers emulator rows an Open emulator form button, not a bare link', async () => {
    const api = await harness();
    const emulator = {
      hwId: 'emu-open-button',
      fw: 'emulator/0.1.0',
      panel: 'uc8179-800x480',
    } as const;
    const attempt = await api.pair(emulator);
    expect(await api.dashboard.pairByCode(attempt.pairingCode!)).toMatchObject({
      ok: true,
    });
    const paired = await api.pair(emulator);
    expect(paired.status).toBe(200);

    const html = await renderDevices(api);
    const row = pairedDeviceRow(html, 'emu-open-button');

    expect(row).toContain('Emulator');
    expect(row).toContain('Open emulator');
    expect(row).not.toMatch(/href="\/emulator/);
    expect(row).toMatch(/<input type="hidden" name="id"/);
  });

  it('adds no emulator link or new action to a paired Browser display row', async () => {
    const api = await harness();
    const display = {
      hwId: 'display-launch-button',
      fw: 'display/0.1.0',
      panel: 'uc8179-800x480',
    } as const;
    const attempt = await api.pair(display);
    expect(attempt.status).toBe(202);
    expect(await api.dashboard.pairByCode(attempt.pairingCode!)).toMatchObject(
      { ok: true },
    );
    const paired = await api.pair(display);
    expect(paired.status).toBe(200);

    const html = await renderDevices(api);
    const row = pairedDeviceRow(html, 'display-launch-button');

    expect(row).toContain('Browser display');
    expect(row).not.toMatch(/<a\b/);
    expect(row).not.toContain('Open emulator');
    expect(row).not.toMatch(/copy link|\bQR\b/i);
  });
});
