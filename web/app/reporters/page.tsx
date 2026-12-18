/**
 * The Reporters page (web/SPEC.md → Dashboard screens → Reporters).
 *
 * One screen of the dashboard: create a token for each machine that pushes
 * locally-only data (the reporter on your computers) and revoke one to cut it
 * off. Each row shows when that machine last pushed, so a silent reporter is
 * obvious. Tokens are stored hashed, so the plaintext appears only once, in the
 * create form's result.
 */

import { DashboardShell } from '@/components/dashboard-shell';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { runtimeDeps } from '@/api/runtime';
import { listReporters, type ReporterSummary } from '@/ingest';

import { revokeReporterAction } from './actions';
import { NewReporterForm } from './new-reporter-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Reporters · paperboy' };

export default async function ReportersPage() {
  const { db } = await runtimeDeps();
  const reporters = await listReporters(db);

  return (
    <DashboardShell title="Reporters">
      <Card>
        <CardHeader>
          <CardTitle>Create a reporter token</CardTitle>
          <CardDescription>
            One per machine. The reporter pushes Claude Code plan limits to the
            server with it; tokens are stored hashed and can be revoked here.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <NewReporterForm />
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">
          Reporters ({reporters.length})
        </h2>
        {reporters.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No reporters yet. Create a token above.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {reporters.map((reporter) => (
              <ReporterRow key={reporter.id} reporter={reporter} />
            ))}
          </ul>
        )}
      </section>
    </DashboardShell>
  );
}

/** One reporter: its machine, when it last pushed, and a revoke button. */
function ReporterRow({ reporter }: { readonly reporter: ReporterSummary }) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg border p-4">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium">{reporter.name}</span>
        <span className="text-sm text-muted-foreground">
          {reporter.lastPushAt
            ? `Last push ${formatInstant(reporter.lastPushAt)}`
            : 'No pushes yet'}
        </span>
      </div>
      <form action={revokeReporterAction}>
        <input type="hidden" name="id" value={reporter.id} />
        <Button type="submit" variant="destructive" size="sm">
          Revoke
        </Button>
      </form>
    </li>
  );
}

/** `YYYY-MM-DD HH:MM UTC`, from the stored instant. */
function formatInstant(at: Date): string {
  return `${at.toISOString().slice(0, 10)} ${at.toISOString().slice(11, 16)} UTC`;
}
