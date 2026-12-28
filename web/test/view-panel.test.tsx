import { readFileSync } from 'node:fs';

import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import {
  MissingLinkView,
  RevokedView,
  ViewPanel,
  VIEW_MISSING_MESSAGE,
  VIEW_REVOKED_MESSAGE,
} from '../app/display/view-panel';
import { realTimers } from '../src/browser-device/core';
import { createBrowserView } from '../src/browser-device/view';

describe('view panel server render', () => {
  it('is the same on every render and contains no Device id or token', () => {
    const first = renderToString(<ViewPanel deviceId="dev_abc123" />);
    const second = renderToString(<ViewPanel deviceId="dev_abc123" />);

    expect(first).toBe(second);
    expect(first).not.toContain('dev_abc123');
    expect(first).not.toContain('>Next<');
    expect(first).not.toContain('>Mode<');
    expect(first).not.toContain('>Full<');
    expect(first).not.toContain('E-ink flash');
    expect(first).not.toContain('1×');
    expect(first).not.toContain('2×');
    expect(first).not.toContain('Fit');
    expect(first).not.toContain('Pairing code');
  });

  it('renders the frame canvas at the full panel size on the black stage', () => {
    const html = renderToString(<ViewPanel deviceId="dev_abc123" />);

    expect(html).toContain('<canvas');
    expect(html).toContain('width="800"');
    expect(html).toContain('height="480"');
  });

  it('starts from an idle, storage-free view snapshot', () => {
    const view = createBrowserView({
      timers: realTimers,
      fetch: async () => new Response(null),
      resolveToken: () => 'a-secret-token',
    });

    expect(view.getServerSnapshot()).toBe(view.getState());
    expect(view.getState().status).toBe('loading');
    expect(view.getState().nextPollSeconds).toBeNull();
    expect(JSON.stringify(view.getServerSnapshot())).not.toContain(
      'a-secret-token',
    );
    expect(JSON.stringify(view.getServerSnapshot())).not.toContain(
      'dev_abc123',
    );
    view.stop();
  });

  it('shows the revoked screen with where to open the link again', () => {
    const html = renderToString(<RevokedView />);

    expect(html).toContain(VIEW_REVOKED_MESSAGE);
    expect(html).toContain('Devices page');
  });

  it('shows a distinct screen when this browser has no view link at all', () => {
    const html = renderToString(<MissingLinkView />);

    expect(html).toContain(VIEW_MISSING_MESSAGE);
    expect(html).toContain('Devices page');
    expect(html).not.toContain('revoked');
  });

  it('ships a view manifest without a start_url, so a home-screen launch keeps the fragment', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../public/view.webmanifest', import.meta.url), 'utf8'),
    ) as Record<string, unknown>;

    expect(manifest.name).toBe('paperboy');
    expect(manifest.orientation).toBe('landscape');
    expect(manifest.theme_color).toBe('#000000');
    expect(Object.hasOwn(manifest, 'start_url')).toBe(false);
  });
});
