/**
 * The bare `/display` page (ticket #130, ADR 0013, web/SPEC.md → Browser
 * display).
 *
 * It no longer pairs: it lists this browser's stored view links and never mints
 * a hardware id or posts to `/devices/pair`. The list is read from
 * `localStorage` only after mount, so the server render and first client render
 * agree and a fresh browser shows the Devices-page hint, not a pairing screen.
 */

import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { DisplayLinks, ViewLinkList } from '../app/display/display-links';
import DisplayPage from '../app/display/page';
import type { BrowserStorageLike } from '../src/lib/browser-storage';
import {
  storedViewLinks,
  writeViewName,
  writeViewToken,
} from '../src/display/view-token';

/** An enumerable `localStorage` slice, like the browser's. */
function enumerableStorage(): BrowserStorageLike {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
  };
}

describe('the bare /display page', () => {
  it('server-renders the same markup twice, without pairing or a generated id', () => {
    const first = renderToString(<DisplayPage />);
    const second = renderToString(<DisplayPage />);

    expect(first).toBe(second);
    expect(first).toContain('Browser display');
    expect(first).not.toContain('Pairing code');
    expect(first).not.toContain('display-');
    expect(first).not.toContain('/devices/pair');
  });

  it('reads no stored link and shows no Device on its first render', () => {
    // The effect has not run under the server renderer, so both the server and
    // the first client render show only the heading.
    const html = renderToString(<DisplayLinks />);

    expect(html).toContain('Browser display');
    expect(html).not.toContain('/display/');
  });

  it('points at the Devices page when this browser has no view links', () => {
    const html = renderToString(<ViewLinkList links={[]} />);

    expect(html).toContain('Open a device from the');
    expect(html).toContain('Devices page');
    expect(html).not.toContain('/display/');
  });

  it('lists a link to each Device this browser holds a view token for', () => {
    const storage = enumerableStorage();
    writeViewToken(storage, 'dev_abc123', 'token-a');
    writeViewName(storage, 'dev_abc123', 'Kitchen');
    writeViewToken(storage, 'dev_def456', 'token-b');

    const links = storedViewLinks(storage);
    expect(links).toEqual([
      { deviceId: 'dev_abc123', name: 'Kitchen' },
      { deviceId: 'dev_def456', name: null },
    ]);

    const html = renderToString(<ViewLinkList links={links} />);
    expect(html).toContain('href="/display/dev_abc123"');
    expect(html).toContain('href="/display/dev_def456"');
    // The name is shown when known; the id is the fallback.
    expect(html).toContain('Kitchen');
    expect(html).toContain('dev_def456');
    expect(html).not.toContain('Devices page');
  });
});
