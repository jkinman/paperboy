/**
 * Browser display installability (ticket #100, web/SPEC.md → Browser display).
 *
 * `/display` must install to a tablet home screen as a standalone landscape app
 * named `paperboy`, open chrome-free with its own Apple meta tags and title, and
 * show a dismissible Add to Home Screen hint only to normal-tab visitors. The
 * manifest, metadata and standalone/hint policy are plain values and pure
 * functions, tested here without a browser or network; the display shell's
 * client wiring stays thin.
 */

import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import DisplayPage, { metadata, viewport } from '../app/display/page';
import { isProtectedPath } from '../src/auth/paths';
import {
  INSTALL_HINT_DISMISSED_KEY,
  isStandalone,
  readInstallHintDismissed,
  shouldShowInstallHint,
  writeInstallHintDismissed,
  type InstallHintStorage,
} from '../src/display/install';

const publicDir = fileURLToPath(new URL('../public/', import.meta.url));
const manifestPath = fileURLToPath(
  new URL('../public/display.webmanifest', import.meta.url),
);

interface ManifestIcon {
  readonly src: string;
  readonly sizes: string;
  readonly type: string;
  readonly purpose?: string;
}

interface WebAppManifest {
  readonly name: string;
  readonly short_name: string;
  readonly start_url: string;
  readonly scope?: string;
  readonly display: string;
  readonly orientation: string;
  readonly background_color: string;
  readonly theme_color: string;
  readonly icons: readonly ManifestIcon[];
}

async function displayManifest(): Promise<WebAppManifest> {
  return JSON.parse(await readFile(manifestPath, 'utf8')) as WebAppManifest;
}

describe('display web-app manifest', () => {
  it('installs /display as a standalone landscape black paperboy app', async () => {
    const manifest = await displayManifest();

    expect(manifest.name).toBe('paperboy');
    expect(manifest.short_name).toBe('paperboy');
    expect(manifest.start_url).toBe('/display');
    expect(manifest.display).toBe('standalone');
    expect(manifest.orientation).toBe('landscape');
    expect(manifest.background_color).toBe('#000000');
    expect(manifest.theme_color).toBe('#000000');
  });

  it('ships placeholder home-screen icons whose static files are public', async () => {
    const manifest = await displayManifest();

    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);
    expect(
      manifest.icons.some(
        (icon) =>
          icon.sizes === '192x192' &&
          icon.type === 'image/png' &&
          icon.purpose === 'any',
      ),
    ).toBe(true);
    expect(
      manifest.icons.some(
        (icon) =>
          icon.sizes === '512x512' &&
          icon.type === 'image/png' &&
          icon.purpose === 'any',
      ),
    ).toBe(true);

    for (const icon of manifest.icons) {
      expect(icon.src).toMatch(/^\//);
      await expect(
        access(path.join(publicDir, icon.src.slice(1))),
      ).resolves.toBeUndefined();
      expect(isProtectedPath(icon.src)).toBe(false);
    }
  });
});

describe('display route metadata', () => {
  it('declares its own installable Apple web-app metadata and title', () => {
    expect(metadata.title).toBe('paperboy');
    expect(metadata.applicationName).toBe('paperboy');
    expect(metadata.manifest).toBe('/display.webmanifest');
    expect(metadata.appleWebApp).toEqual({
      capable: true,
      title: 'paperboy',
      statusBarStyle: 'black-translucent',
    });
    const icons = metadata.icons;
    const apple =
      icons !== null &&
      icons !== undefined &&
      typeof icons === 'object' &&
      !Array.isArray(icons) &&
      'apple' in icons
        ? icons.apple
        : undefined;
    expect(apple).toEqual([
      { url: '/apple-touch-icon.png', type: 'image/png', sizes: '180x180' },
    ]);
  });

  it('pins a black, non-scaling viewport', () => {
    expect(viewport).toEqual({
      width: 'device-width',
      initialScale: 1,
      maximumScale: 1,
      userScalable: false,
      viewportFit: 'cover',
      themeColor: '#000000',
    });
  });

  it('server-renders the bare display without dashboard chrome', () => {
    const html = renderToString(<DisplayPage />);

    expect(html).toContain('fixed inset-0');
    expect(html).toContain('Pairing code');
    expect(html).not.toContain('<header');
    expect(html).not.toContain('Sign out');
    expect(html).not.toContain('Overview');
    expect(html).not.toContain('Layouts');
  });
});

/** A localStorage stand-in for the install-hint preference. */
function memoryHintStorage(): {
  readonly storage: InstallHintStorage;
  readonly values: Map<string, string>;
} {
  const values = new Map<string, string>();
  return {
    values,
    storage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        values.set(key, value);
      },
    },
  };
}

describe('standalone detection and install hint policy', () => {
  it('is standalone from either the display mode or navigator.standalone', () => {
    expect(
      isStandalone({
        displayModeStandalone: false,
        navigatorStandalone: false,
      }),
    ).toBe(false);
    expect(
      isStandalone({
        displayModeStandalone: true,
        navigatorStandalone: false,
      }),
    ).toBe(true);
    expect(
      isStandalone({
        displayModeStandalone: false,
        navigatorStandalone: true,
      }),
    ).toBe(true);
    expect(
      isStandalone({
        displayModeStandalone: true,
        navigatorStandalone: true,
      }),
    ).toBe(true);
  });

  it('shows the hint only in a normal tab that has not dismissed it', () => {
    expect(
      shouldShowInstallHint({ standalone: false, dismissed: false }),
    ).toBe(true);
    expect(
      shouldShowInstallHint({ standalone: false, dismissed: true }),
    ).toBe(false);
    expect(
      shouldShowInstallHint({ standalone: true, dismissed: false }),
    ).toBe(false);
    expect(
      shouldShowInstallHint({ standalone: true, dismissed: true }),
    ).toBe(false);
  });

  it('remembers a dismissal locally across reads', () => {
    const { storage, values } = memoryHintStorage();

    expect(readInstallHintDismissed(storage)).toBe(false);
    expect(readInstallHintDismissed(null)).toBe(false);

    writeInstallHintDismissed(storage);

    expect(values.get(INSTALL_HINT_DISMISSED_KEY)).toBe('1');
    expect(readInstallHintDismissed(storage)).toBe(true);
  });

  it('tolerates unavailable storage without breaking the hint', () => {
    const blocked: InstallHintStorage = {
      getItem() {
        throw new Error('storage blocked');
      },
      setItem() {
        throw new Error('storage blocked');
      },
    };

    expect(readInstallHintDismissed(blocked)).toBe(false);
    expect(() => writeInstallHintDismissed(blocked)).not.toThrow();
    expect(() => writeInstallHintDismissed(null)).not.toThrow();
  });
});
