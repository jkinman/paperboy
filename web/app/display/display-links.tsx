'use client';

import { useEffect, useState } from 'react';

import {
  storedViewLinks,
  type StoredViewLink,
} from '@/display/view-token';
import { browserLocalStorage } from '@/lib/browser-storage';

export function DisplayLinks() {
  const [links, setLinks] = useState<readonly StoredViewLink[] | null>(null);

  useEffect(() => {
    setLinks(storedViewLinks(browserLocalStorage()));
  }, []);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-black px-6 py-10 text-white">
      <ViewLinkList links={links} />
    </main>
  );
}

export function ViewLinkList({
  links,
}: {
  readonly links: readonly StoredViewLink[] | null;
}) {
  return (
    <section className="flex w-full max-w-md flex-col gap-4">
      <h1 className="text-lg font-semibold">Browser display</h1>
      {links === null ? null : links.length === 0 ? (
        <p className="text-sm text-white/70">
          Open a device from the{' '}
          <a className="underline" href="/devices">
            Devices page
          </a>
          .
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {links.map((link) => (
            <li key={link.deviceId}>
              <a
                className="flex items-center justify-between rounded-lg border border-white/20 px-4 py-3 text-sm transition-colors hover:bg-white/10"
                href={`/display/${encodeURIComponent(link.deviceId)}`}
              >
                {link.name ?? link.deviceId}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
