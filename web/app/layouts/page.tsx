/**
 * The Layouts index (web/SPEC.md → Dashboard screens → Layout editor).
 *
 * The list of layouts the owner can edit, and a form to start a new one. Each
 * row opens the editor at `/layouts/[id]`, which holds the 800x480 canvas, the
 * grid placement and the live server-rendered preview.
 */

import Link from 'next/link';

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
import { listLayoutSummaries } from '@/dashboard/layouts';

import { createLayoutAction } from './actions';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Layouts · paperboy' };

export default async function LayoutsPage() {
  const { db } = await runtimeDeps();
  const layouts = await listLayoutSummaries(db);

  return (
    <DashboardShell title="Layouts">
      <Card>
        <CardHeader>
          <CardTitle>New layout</CardTitle>
          <CardDescription>
            An arrangement of widgets that fills the 800×480 panel. You add,
            move and resize widgets on a grid, and the preview is the real
            server-rendered frame.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form action={createLayoutAction} className="flex items-end gap-2">
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="new-layout-name">Name</Label>
              <Input
                id="new-layout-name"
                name="name"
                placeholder="Work"
                autoComplete="off"
              />
            </div>
            <Button type="submit">Create</Button>
          </form>
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">
          Layouts ({layouts.length})
        </h2>
        {layouts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No layouts yet. Create one above.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {layouts.map((layout) => (
              <li key={layout.id}>
                <Link href={`/layouts/${layout.id}`} className="block">
                  <Card className="transition-colors hover:border-foreground/30">
                    <CardContent className="flex items-center justify-between gap-3 p-4">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium">{layout.name}</span>
                        <span className="text-sm text-muted-foreground">
                          {layout.widgetCount === 1
                            ? '1 widget'
                            : `${layout.widgetCount} widgets`}
                        </span>
                      </div>
                      <span className="text-sm text-muted-foreground">
                        Edited {formatDay(layout.updatedAt)}
                      </span>
                    </CardContent>
                  </Card>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </DashboardShell>
  );
}

/** `YYYY-MM-DD`, from the stored instant (UTC, so it is deterministic). */
function formatDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}
