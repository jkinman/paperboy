/**
 * The browser display panel's server render (web/SPEC.md → Browser display).
 *
 * `/display` is a public client component rendered on the server before
 * hydration. Its device reads its hardware id and credential from the browser
 * profile's storage (and mints a `display-…` id), which the server does not
 * have; if the first client render used those values React would report a
 * hydration mismatch. This test renders the panel twice on its own and proves
 * the markup is identical and carries no generated hardware id, and that the
 * device's server snapshot is storage-free.
 */

import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  DisplayPanel,
  InactiveDisplay,
} from '../app/display/display-panel';
import { memoryStorage } from '../src/browser-device/core';
import { createBrowserDisplay } from '../src/display/device';
import { createDisplaySession } from '../src/display/session';
import { createMemoryTabTransports } from '../src/lib/tab-guard';

describe('browser display panel server render', () => {
  it('is the same on every render and contains no generated hardware id', () => {
    const first = renderToString(<DisplayPanel />);
    const second = renderToString(<DisplayPanel />);

    expect(first).toBe(second);
    expect(first).not.toContain('display-');
    expect(first).toContain('Pairing code');
    expect(first).toContain('/devices');
    expect(first).toContain('······');
    // The key strip starts hidden, so the server-rendered panel is clean.
    expect(first).not.toContain('>Next<');
    expect(first).not.toContain('>Mode<');
    expect(first).not.toContain('>Full<');
    expect(first).not.toContain('Factory reset');
    // E-ink flash is read from profile storage only after mount, so the server
    // render never reads a preference or shows the toggle.
    expect(first).not.toContain('E-ink flash');
  });

  it('starts from a storage-free snapshot that a first client render can match', () => {
    const display = createBrowserDisplay({
      storage: memoryStorage(),
      fetch: async () => new Response(null),
    });

    expect(display.getServerSnapshot()).toBe(display.getState());
    expect(display.getServerSnapshot().hwId).toBe('');
    expect(display.getServerSnapshot().deviceId).toBeNull();
    expect(JSON.stringify(display.getServerSnapshot())).not.toContain(
      'display-',
    );
  });

  it('starts from an idle, storage-free tab session snapshot', () => {
    const tabs = createMemoryTabTransports();
    const session = createDisplaySession({
      storage: memoryStorage(),
      fetch: async () => new Response(null),
      transport: tabs.connect('display'),
      tabId: 'ssr-tab',
    });

    expect(session.getServerSnapshot()).toBe(session.getState());
    expect(session.getState().tabStatus).toBe('idle');
    expect(session.getState().holderId).toBeNull();
    expect(session.getState().display.hwId).toBe('');
    expect(JSON.stringify(session.getServerSnapshot())).not.toContain(
      'display-',
    );
    session.close();
  });

  it('shows the already-open message with Use this tab while waiting or passive', () => {
    const waiting = renderToString(
      <InactiveDisplay passive={false} onUseThisTab={() => {}} />,
    );
    expect(waiting).toContain(
      'This browser display is already open in another tab',
    );
    expect(waiting).toContain('Use this tab');

    const passive = renderToString(
      <InactiveDisplay passive onUseThisTab={() => {}} />,
    );
    expect(passive).toContain(
      'This browser display is paused while another tab is active',
    );
    expect(passive).toContain('Use this tab');
  });
});
