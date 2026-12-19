'use client';

/**
 * The bare `/display` page (ticket #130, ADR 0013, web/SPEC.md → Browser
 * display).
 *
 * It no longer pairs: a browser is not a Device. It lists the Devices this
 * browser holds a **view link** for ({@link storedViewDeviceIds}, keyed by
 * `paperboy.view.token.<deviceId>`), each linking to `/display/<deviceId>`, or
 * points the owner at the Devices page when there are none. It mints no
 * hardware id and never posts to `/devices/pair`. Storage is read only after
 * mount, so the server render and first client render agree.
 */

import { useEffect, useState } from 'react';

import { storedViewDeviceIds } from '@/display/view-token';
import { browserLocalStorage } from '@/lib/browser-storage';

/** The bare display page body: this browser's view links, read after mount. */
export function DisplayLinks() {
  const [deviceIds, setDeviceIds] = useState<readonly string[] | null>(null);

  useEffect(() => {
    setDeviceIds(storedViewDeviceIds(browserLocalStorage()));
  }, []);

  return (
    <main className="flex min-h-dvh items-center justify-center bg-black px-6 py-10 text-white">
      <ViewLinkList deviceIds={deviceIds} />
    </main>
  );
}

/**
 * The list of Devices this browser can open, or the hint that points at the
 * Devices page. `null` means storage has not been read yet, so the server and
 * first client renders match.
 */
export function ViewLinkList({
  deviceIds,
}: {
  readonly deviceIds: readonly string[] | null;
}) {
  return (
    <section className="flex w-full max-w-md flex-col gap-4">
      <h1 className="text-lg font-semibold">Browser display</h1>
      {deviceIds === null ? null : deviceIds.length === 0 ? (
        <p className="text-sm text-white/70">
          Open a device from the{' '}
          <a className="underline" href="/devices">
            Devices page
          </a>
          .
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {deviceIds.map((deviceId) => (
            <li key={deviceId}>
              <a
                className="flex items-center justify-between rounded-lg border border-white/20 px-4 py-3 font-mono text-sm transition-colors hover:bg-white/10"
                href={`/display/${encodeURIComponent(deviceId)}`}
              >
                {deviceId}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
