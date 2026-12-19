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
