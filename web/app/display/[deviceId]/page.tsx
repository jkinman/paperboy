/**
 * The public view of one existing Device (ticket #129, ADR 0013, web/SPEC.md →
 * View links).
 *
 * `/display/<deviceId>` shows one Device full-screen through a view link: no
 * pairing, no hardware id and no status reports — the token travels in the
 * `#k=` fragment, with the Device's name in `n`, and both are remembered per
 * Device id. It stays outside the dashboard session, like the bare `/display`
 * list.
 *
 * It carries the `paperboy` name, icons and Apple meta tags and the same black,
 * landscape viewport as `/display`, with its own manifest (`/view.webmanifest`)
 * that deliberately has no `start_url`: the display's manifest `start_url` would
 * drop the token fragment on an Add to Home Screen launch, while a manifest
 * without one defaults to the current URL and keeps it.
 */

import type { Metadata, Viewport } from 'next';

import { ViewPanel } from '../view-panel';

export const metadata: Metadata = {
  title: 'paperboy',
  applicationName: 'paperboy',
  manifest: '/view.webmanifest',
  appleWebApp: {
    capable: true,
    title: 'paperboy',
    statusBarStyle: 'black-translucent',
  },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      {
        url: '/android-chrome-192x192.png',
        type: 'image/png',
        sizes: '192x192',
      },
      {
        url: '/android-chrome-512x512.png',
        type: 'image/png',
        sizes: '512x512',
      },
    ],
    apple: [
      { url: '/apple-touch-icon.png', type: 'image/png', sizes: '180x180' },
    ],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#000000',
};

export default async function ViewDevicePage({
  params,
}: {
  readonly params: Promise<{ readonly deviceId: string }>;
}) {
  const { deviceId } = await params;
  return <ViewPanel deviceId={deviceId} />;
}
