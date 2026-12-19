'use client';

/**
 * The bare `/display` page (ticket #130, ADR 0013, web/SPEC.md → Browser
 * display).
 *
 * It no longer pairs: a browser is not a Device. It lists the Devices this
 * browser holds a **view link** for ({@link storedViewLinks}, keyed by
 * `paperboy.view.token.<deviceId>` with the name beside it under
 * `paperboy.view.name.<deviceId>`), each linking to `/display/<deviceId>`, or
 * points the owner at the Devices page when there are none. It shows a Device's
 * name and falls back to its id for a link minted before names shipped. It mints
 * no hardware id and never posts to `/devices/pair`. Storage is read only after
 * mount, so the server render and first client render agree.
 */

import { useEffect, useState } from 'react';

import {
  storedViewLinks,
  type StoredViewLink,
} from '@/display/view-token';
import { browserLocalStorage } from '@/lib/browser-storage';

/** The bare display page body: this browser's view links, read after mount. */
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

/**
 * The list of Devices this browser can open, or the hint that points at the
 * Devices page. `null` means storage has not been read yet, so the server and
 * first client renders match. Each Device shows its name, or its id when the
 * link carried none.
 */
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
