'use client';

/**
 * The `/emulator` chooser (ticket #103; web/SPEC.md → Device emulator).
 *
 * Lists the emulators saved in this browser — their dashboard Device name,
 * hardware id and paired/unpaired state — each linking to `/emulator/<hwId>`,
 * plus a **New emulator** button that mints and saves a fresh tokenless `emu-…`
 * record and navigates to its URL so it starts pairing. The dashboard Device
 * names arrive from the protected server page;
 * the saved records are read from localStorage after mount, never during the
 * server render, so server and client markup agree.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  createNewEmulatorPath,
  loadEmulatorChoices,
  type DashboardDeviceName,
  type EmulatorChoice,
} from '@/emulator/chooser';
import { browserStorage, emulatorPath } from '@/emulator/registry';

export function EmulatorChooser({
  devices,
}: {
  readonly devices: readonly DashboardDeviceName[];
}) {
  const [choices, setChoices] = useState<readonly EmulatorChoice[] | null>(
    null,
  );

  useEffect(() => {
    setChoices(loadEmulatorChoices(browserStorage(), devices));
  }, [devices]);

  const startNew = () => {
    window.location.assign(createNewEmulatorPath(browserStorage()));
  };

  return <EmulatorChooserCard choices={choices} onNew={startNew} />;
}

/** The chooser's markup for a given set of choices (null until loaded). */
export function EmulatorChooserCard({
  choices,
  onNew,
}: {
  readonly choices: readonly EmulatorChoice[] | null;
  readonly onNew: () => void;
}) {
  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Saved emulators</CardTitle>
          <CardDescription>
            Emulators saved in this browser. Each opens at its own URL and
            resumes its pairing.
          </CardDescription>
        </div>
        <Button type="button" onClick={onNew}>
          New emulator
        </Button>
      </CardHeader>
      <CardContent>
        {choices === null ? (
          <p className="text-sm text-muted-foreground">
            Reading saved emulators…
          </p>
        ) : choices.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No saved emulators yet. Choose New emulator to create one.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {choices.map((choice) => (
              <li key={choice.hwId}>
                <Link
                  href={emulatorPath(choice.hwId)}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 hover:bg-muted"
                >
                  <span className="flex flex-col gap-0.5">
                    <span className="font-medium">{choice.name}</span>
                    <span className="font-mono text-sm text-muted-foreground">
                      {choice.hwId}
                    </span>
                  </span>
                  <StateBadge paired={choice.paired} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

/** The paired / unpaired pill for one saved emulator. */
function StateBadge({ paired }: { readonly paired: boolean }) {
  if (paired) {
    return (
      <span className="flex items-center gap-1.5 text-sm font-medium text-emerald-600 dark:text-emerald-400">
        <span className="size-2 rounded-full bg-emerald-500" aria-hidden />
        Paired
      </span>
    );
  }
  return (
    <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
      <span className="size-2 rounded-full bg-muted-foreground/50" aria-hidden />
      Unpaired
    </span>
  );
}
