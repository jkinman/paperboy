/**
 * The Devices page's view links (ticket #128, ADR 0013, web/SPEC.md → Dashboard
 * screens → Devices).
 *
 * The seams are the server-rendered Devices page and the server actions its
 * forms post. The owner sees **Open in browser** on every paired row and each
 * row's view links with **Revoke**; the actions mint and revoke against the real
 * database. The Browser display setup card is gone.
 */

import { renderToStaticMarkup } from 'react-dom/server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ApiDeps } from '../src/api/deps';
import { DEV_DEVICE_ID } from '../src/db/seed';
import { hashToken } from '../src/device/tokens';
import { createApiHarness, type ApiHarness } from './api-harness';

const runtime = vi.hoisted(() => ({ deps: null as ApiDeps | null }));

vi.mock('../src/auth/actions', () => ({
  signOutAction: async () => {},
}));
vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn(),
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
import {
  openInBrowserAction,
  revokeViewLinkAction,
} from '../app/devices/actions';

const redirectMock = vi.mocked(redirect);
const revalidatePathMock = vi.mocked(revalidatePath);

const open: ApiHarness[] = [];

async function harness(): Promise<ApiHarness> {
  const api = await createApiHarness();
  open.push(api);
  return api;
}

afterEach(async () => {
  runtime.deps = null;
  redirectMock.mockClear();
  revalidatePathMock.mockClear();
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

/**
 * One row's HTML from the Paired devices section. The row may contain its own
 * nested `<li>` items (its view links), so it walks the enclosing list item
 * rather than stopping at the first `</li>`.
 */
function pairedDeviceRow(html: string, hwId: string): string {
  const heading = html.indexOf('Paired devices');
  const afterHeading = html.indexOf('</h2>', heading);
  const paired = html.slice(afterHeading === -1 ? heading : afterHeading);
  const at = paired.indexOf(hwId);
  if (at === -1) {
    return '';
  }
  const start = paired.lastIndexOf('<li>', at);
  if (start === -1) {
    return '';
  }
  let depth = 0;
  for (let i = start; i < paired.length; ) {
    if (
      paired.startsWith('<li', i) &&
      (paired[i + 3] === '>' || paired[i + 3] === ' ' || paired[i + 3] === '\n')
    ) {
      depth += 1;
      i += '<li'.length;
    } else if (paired.startsWith('</li>', i)) {
      depth -= 1;
      i += '</li>'.length;
      if (depth === 0) {
        return paired.slice(start, i);
      }
    } else {
      i += 1;
    }
  }
  return paired.slice(start);
}

/** The plaintext token carried in a `/display/<id>#k=<token>&n=<name>` URL. */
function tokenFromHref(href: string): string {
  const at = href.indexOf('#');
  if (at === -1) {
    return '';
  }
  return new URLSearchParams(href.slice(at + 1)).get('k') ?? '';
}

describe('Devices page: Open in browser', () => {
  it('offers Open in browser on every paired row and drops the setup card', async () => {
    const api = await harness();
    const html = await renderDevices(api);

    // The Browser display setup card is gone.
    expect(html).not.toContain('Open browser display');
    expect(html).not.toContain('Add to Home Screen');

    const row = pairedDeviceRow(html, 'dev');
    expect(row).toContain('Open in browser');
    expect(row).toMatch(/<input type="hidden" name="id"/);
  });

  it('mints exactly one link, opens /display/<id> with the token in the fragment, and creates no Device', async () => {
    const api = await harness();
    runtime.deps = api.deps;
    const before = await api.dashboard.listDevices();

    const form = new FormData();
    form.set('id', DEV_DEVICE_ID);
    await openInBrowserAction(form);

    const links = await api.viewLinks.list(DEV_DEVICE_ID);
    expect(links).toHaveLength(1);

    expect(redirectMock).toHaveBeenCalledTimes(1);
    const href = String(redirectMock.mock.calls[0]![0]);
    const token = tokenFromHref(href);
    expect(href).toBe(
      `/display/${encodeURIComponent(DEV_DEVICE_ID)}#k=${encodeURIComponent(token)}` +
        `&n=${encodeURIComponent('Development device')}`,
    );

    // The fragment token is the plaintext whose hash was stored, and it works.
    expect(hashToken(token)).toBe(links[0]!.tokenHash);
    expect((await api.view(token).getFrame()).status).toBe(200);

    // No Device row was created by opening a view.
    const after = await api.dashboard.listDevices();
    expect(after.map((device) => device.id)).toEqual(
      before.map((device) => device.id),
    );
  });

  it('opens no device that is not there, and mints nothing', async () => {
    const api = await harness();
    runtime.deps = api.deps;

    const form = new FormData();
    form.set('id', 'no-such-device');
    await openInBrowserAction(form);

    expect(redirectMock).toHaveBeenCalledWith('/devices');
    expect(await api.viewLinks.list('no-such-device')).toHaveLength(0);
  });
});

describe('Devices page: view links list', () => {
  it("lists each row's links with created and last-used times, or never used", async () => {
    const api = await harness();
    const used = await api.viewLinks.mint(DEV_DEVICE_ID);
    api.clock.advance(90 * 60 * 1000);
    const unused = await api.viewLinks.mint(DEV_DEVICE_ID);
    await api.view(used.token).getFrame();

    const html = await renderDevices(api);
    const row = pairedDeviceRow(html, 'dev');

    expect(row).toContain('View links');
    expect(row).toContain('Created 2026-01-01');
    expect(row).toMatch(/Last used 2026-01-01 01:30 UTC/);
    expect(row).toContain('never used');

    // One Revoke form per link, each carrying its link id.
    expect(row.match(/>Revoke</g)).toHaveLength(2);
    expect(row).toContain(`value="${used.id}"`);
    expect(row).toContain(`value="${unused.id}"`);
  });

  it('collapses the list when a row has no links', async () => {
    const api = await harness();

    const html = await renderDevices(api);
    const row = pairedDeviceRow(html, 'dev');

    expect(row).not.toContain('View links');
    expect(row).not.toContain('Revoke');
  });
});

describe('Devices page: Revoke a view link', () => {
  it('deletes the link, revalidates the page and gets the next view request a 401', async () => {
    const api = await harness();
    runtime.deps = api.deps;
    const { id, token } = await api.viewLinks.mint(DEV_DEVICE_ID);
    expect((await api.view(token).getFrame()).status).toBe(200);

    const form = new FormData();
    form.set('id', id);
    await revokeViewLinkAction(form);

    expect(await api.viewLinks.list(DEV_DEVICE_ID)).toHaveLength(0);
    expect((await api.view(token).getFrame()).status).toBe(401);
    expect(revalidatePathMock).toHaveBeenCalledWith('/devices');
  });
});
