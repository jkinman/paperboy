/**
 * The Rotations screen (web/SPEC.md → Dashboard screens → Rotations).
 *
 * Ordered lists of layouts: create one from the layouts on the server, reorder
 * the layouts within it, and give a layout a dwell override so an important
 * layout stays up longer than the five-minute default. It reads the database
 * through the dashboard's rotation module; every change goes through the
 * module's server actions and revalidates this page.
 */

import { runtimeDeps } from '@/api/runtime';
import { DashboardShell } from '@/components/dashboard-shell';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  listLayoutOptions,
  listRotations,
  MAX_DWELL_SECONDS,
  MIN_DWELL_SECONDS,
  type RotationEntryView,
  type RotationView,
} from '@/dashboard/rotations';

import {
  createRotationAction,
  moveLayoutAction,
  renameRotationAction,
  setDwellAction,
} from './actions';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Rotations · paperboy' };

export default async function RotationsPage() {
  const { db } = await runtimeDeps();
  const [rotations, layouts] = await Promise.all([
    listRotations(db),
    listLayoutOptions(db),
  ]);

  return (
    <DashboardShell title="Rotations">
      <Card>
        <CardHeader>
          <CardTitle>New rotation</CardTitle>
          <CardDescription>
            An ordered list of layouts a device cycles through. Each layout
            dwells five minutes unless you override it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {layouts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No layouts yet. Create one in the layout editor first.
            </p>
          ) : (
            <form action={createRotationAction} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="rotation-name">Name</Label>
                <Input
                  id="rotation-name"
                  name="name"
                  placeholder="Work"
                  required
                />
              </div>
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium">Layouts, in order</legend>
                {layouts.map((layout) => (
                  <label
                    key={layout.id}
                    className="flex items-center gap-2 text-sm"
                  >
                    <input
                      type="checkbox"
                      name="layoutIds"
                      value={layout.id}
                      className="size-4"
                    />
                    {layout.name}
                  </label>
                ))}
                <p className="text-sm text-muted-foreground">
                  Tick them in the order you want them shown.
                </p>
              </fieldset>
              <Button type="submit" className="self-start">
                Create rotation
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">
          Rotations ({rotations.length})
        </h2>
        {rotations.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No rotations yet. Create one above.
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {rotations.map((rotation) => (
              <li key={rotation.id}>
                <RotationCard rotation={rotation} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </DashboardShell>
  );
}

/** One rotation: its name, rename field and its ordered layouts. */
function RotationCard({ rotation }: { readonly rotation: RotationView }) {
  return (
    <Card>
      <CardHeader className="gap-4">
        <div className="flex flex-col gap-1">
          <CardTitle>{rotation.name}</CardTitle>
          <CardDescription>
            {rotation.layouts.length === 1
              ? '1 layout'
              : `${rotation.layouts.length} layouts`}
          </CardDescription>
        </div>
        <form
          action={renameRotationAction.bind(null, rotation.id)}
          className="flex items-end gap-2"
        >
          <div className="flex flex-1 flex-col gap-2">
            <Label htmlFor={`rename-${rotation.id}`}>Rename</Label>
            <Input
              id={`rename-${rotation.id}`}
              name="name"
              defaultValue={rotation.name}
            />
          </div>
          <Button type="submit" variant="outline" size="sm">
            Save
          </Button>
        </form>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {rotation.layouts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            This rotation has no layouts.
          </p>
        ) : (
          rotation.layouts.map((entry, index) => (
            <RotationEntry
              key={entry.layoutId}
              rotationId={rotation.id}
              entry={entry}
              isFirst={index === 0}
              isLast={index === rotation.layouts.length - 1}
            />
          ))
        )}
      </CardContent>
    </Card>
  );
}

/** One layout's place in a rotation: its position, dwell and controls. */
function RotationEntry({
  rotationId,
  entry,
  isFirst,
  isLast,
}: {
  readonly rotationId: string;
  readonly entry: RotationEntryView;
  readonly isFirst: boolean;
  readonly isLast: boolean;
}) {
  const fieldId = `dwell-${rotationId}-${entry.layoutId}`;
  return (
    <div className="flex flex-col gap-3 border-t pt-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium">{entry.layoutName}</span>
        <span className="text-sm text-muted-foreground">
          {entry.dwellOverride === null ? 'Default' : 'Override'} ·{' '}
          {formatSeconds(entry.dwellSeconds)}
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <form action={moveLayoutAction.bind(null, rotationId, entry.layoutId, 'up')}>
          <Button type="submit" variant="outline" size="icon" disabled={isFirst}>
            ↑
          </Button>
        </form>
        <form action={moveLayoutAction.bind(null, rotationId, entry.layoutId, 'down')}>
          <Button type="submit" variant="outline" size="icon" disabled={isLast}>
            ↓
          </Button>
        </form>
        <form
          action={setDwellAction.bind(null, rotationId, entry.layoutId)}
          className="flex items-end gap-2"
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor={fieldId}>Dwell (s)</Label>
            <Input
              id={fieldId}
              name="dwellSeconds"
              type="number"
              min={MIN_DWELL_SECONDS}
              max={MAX_DWELL_SECONDS}
              placeholder="300"
              defaultValue={entry.dwellOverride ?? ''}
              className="w-24"
            />
          </div>
          <Button type="submit" variant="outline" size="sm">
            Save
          </Button>
        </form>
      </div>
    </div>
  );
}

/** A dwell in seconds, e.g. 300 → "5 min", 90 → "90 s". */
function formatSeconds(seconds: number): string {
  if (seconds >= 60 && seconds % 60 === 0) {
    return `${seconds / 60} min`;
  }
  return `${seconds} s`;
}
