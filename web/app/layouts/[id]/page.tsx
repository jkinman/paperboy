/**
 * The Layout editor (web/SPEC.md → Dashboard screens → Layout editor).
 *
 * One layout: an 800×480 canvas on the 4×3 grid where the owner adds, moves and
 * resizes widget instances and edits their settings, and the live preview — the
 * real server-rendered frame, fitted to the page by default and at an exact 1×
 * or 2× on demand. The page reads the layout and renders its first preview on
 * the server; every later change goes through the editor's server actions.
 */

import Link from 'next/link';
import { notFound } from 'next/navigation';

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
  getLayoutForEditor,
  previewPng,
  widgetOptions,
} from '@/dashboard/layouts';

import { renameLayoutAction } from '../actions';
import { LayoutEditor } from './layout-editor';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Layout editor · paperboy' };

export default async function LayoutEditorPage({
  params,
}: {
  readonly params: Promise<{ readonly id: string }>;
}) {
  const { id } = await params;
  const { db, clock } = await runtimeDeps();
  const layout = await getLayoutForEditor(db, id);
  if (layout === null) {
    notFound();
  }

  const initialPreview = await previewPng(db, layout.widgets, clock.now());

  return (
    <DashboardShell title={layout.name}>
      <Link
        href="/layouts"
        className="text-sm text-muted-foreground hover:text-foreground"
      >
        ← All layouts
      </Link>

      <Card>
        <CardHeader className="gap-1.5">
          <CardTitle>Name</CardTitle>
          <CardDescription>
            What this layout is called wherever it is shown.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form
            action={renameLayoutAction.bind(null, layout.id)}
            className="flex items-end gap-2"
          >
            <div className="flex flex-1 flex-col gap-2">
              <Label htmlFor="layout-name" className="sr-only">
                Layout name
              </Label>
              <Input
                id="layout-name"
                name="name"
                defaultValue={layout.name}
                autoComplete="off"
                required
              />
            </div>
            <Button type="submit" variant="outline" size="sm">
              Rename
            </Button>
          </form>
        </CardContent>
      </Card>

      <LayoutEditor
        layoutId={layout.id}
        options={widgetOptions()}
        initialWidgets={layout.widgets}
        initialPreview={initialPreview}
      />
    </DashboardShell>
  );
}
