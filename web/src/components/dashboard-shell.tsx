import * as React from 'react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { signOutAction } from '@/auth/actions';

/** The dashboard's top-level pages, in nav order. */
const NAV = [
  { href: '/', label: 'Overview' },
  { href: '/devices', label: 'Devices' },
  { href: '/layouts', label: 'Layouts' },
  { href: '/rotations', label: 'Rotations' },
  { href: '/schedules', label: 'Schedules' },
  { href: '/sources', label: 'Sources' },
  { href: '/reporters', label: 'Reporters' },
  { href: '/settings', label: 'Settings' },
  { href: '/emulator', label: 'Emulator' },
] as const;

/**
 * The dashboard shell every page renders inside (web/SPEC.md → Dashboard
 * screens): a compact header that stacks on a phone and sits in one row from
 * `sm:` up. The owner is always signed in by the time a page renders — the
 * dashboard proxy guarantees it — so the header shows the nav and a sign-out
 * button.
 */
export function DashboardShell({
  title,
  children,
}: {
  readonly title: string;
  readonly children: React.ReactNode;
}) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col gap-6 px-4 py-6 sm:px-8 sm:py-10">
      <header className="flex flex-col gap-3 border-b pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-baseline sm:gap-4">
          <Link
            href="/"
            className="flex items-center gap-2 text-lg font-semibold tracking-tight"
          >
            <img
              src="/favicon-48x48.png"
              alt=""
              width={24}
              height={24}
              className="size-6 rounded-md"
            />
            paperboy
          </Link>
          <nav className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-muted-foreground">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="hover:text-foreground"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
        <form action={signOutAction}>
          <Button variant="outline" size="sm" type="submit">
            Sign out
          </Button>
        </form>
      </header>
      <main className="flex flex-1 flex-col gap-6">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
          {title}
        </h1>
        {children}
      </main>
    </div>
  );
}
