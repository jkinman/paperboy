/**
 * The public browser display page (web/SPEC.md → Browser display; tickets #98,
 * #100).
 *
 * `/display` sits outside the dashboard session (ADR 0011): it pairs as a
 * Device with a code like firmware and shows the server's Frames full-screen.
 * It also installs to a tablet home screen as its own standalone landscape web
 * app named `paperboy`, with its own manifest, Apple meta tags and black,
 * non-scaling viewport. The device's behaviour lives in `@/display/device`; the
 * panel renders it.
 */

import type { Metadata, Viewport } from 'next';

import { DisplayPanel } from './display-panel';

export const metadata: Metadata = {
  title: 'paperboy',
  applicationName: 'paperboy',
  manifest: '/display.webmanifest',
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

export default function DisplayPage() {
  return <DisplayPanel />;
}
