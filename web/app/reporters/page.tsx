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
          <CardTitle>What this page is for</CardTitle>
          <CardDescription>
            Use this page only if you want paperboy to show your Claude Code
            plan limits (the 5-hour and weekly percentages) on a Gauge widget.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4 text-sm text-muted-foreground">
          <p>
            Paperboy&rsquo;s server can fetch OpenRouter balances, weather and
            calendars by itself. It <strong>cannot</strong> fetch Claude
            Code&rsquo;s plan limits, because Claude Code only knows them on the
            computer where it is running. A <strong>reporter</strong> is a small
            helper program that runs on that computer and sends those numbers to
            paperboy.
          </p>
          <p>
            You create one token per computer here, give that token to the
            helper on that computer, and then this page shows when each computer
            last checked in. The server adds up the latest numbers from every
            computer and turns them into what the Claude Code gauge displays.
          </p>
          <p className="rounded-md border bg-muted/50 px-3 py-2">
            If you only use OpenRouter, you can ignore this page. It does nothing
            for OpenRouter, weather or calendars.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>How to connect a computer</CardTitle>
          <CardDescription>
            Follow these steps once on each computer where you use Claude Code.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5 text-sm text-muted-foreground">
          <ol className="flex list-decimal flex-col gap-4 pl-5">
            <li>
              <span className="font-medium text-foreground">
                Create a token below.
              </span>{' '}
              Name it after the computer you will run the helper on, for example
              &ldquo;Work laptop&rdquo;. Use a separate token for each computer.
            </li>
            <li>
              <span className="font-medium text-foreground">
                Copy the token right away.
              </span>{' '}
              Paperboy shows the token only once. It stores a hash, not the
              token itself, so if you lose it you will need to create a new one.
            </li>
            <li>
              <span className="font-medium text-foreground">
                Put the token on that computer.
              </span>{' '}
              The paperboy reporter helper reads Claude Code&rsquo;s status-line
              data and sends it to this server at{' '}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                /api/v1/ingest/claude-code
              </code>{' '}
              with the token in an{' '}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                Authorization: Bearer
              </code>{' '}
              header.
            </li>
            <li>
              <span className="font-medium text-foreground">
                Check this page again.
              </span>{' '}
              The computer appears under <strong>Computers</strong> below.
              &ldquo;Last push&rdquo; updates every time it sends a successful
              update. A new computer says &ldquo;No pushes yet&rdquo; until its
              first update arrives.
            </li>
            <li>
              <span className="font-medium text-foreground">
                Stop a computer when you no longer use it there.
              </span>{' '}
              Press <strong>Revoke</strong> beside it. Its next push will be
              rejected.
            </li>
          </ol>

          <div className="flex flex-col gap-3 rounded-md border bg-muted/50 p-4">
            <p>
              <strong className="text-foreground">
                The helper is still being built.
              </strong>{' '}
              Creating a token works today, but there is no installable reporter
              helper yet. Until it ships, you can test a token by sending a
              request yourself. A{' '}
              <code className="rounded bg-muted px-1 py-0.5 text-xs">
                202 Accepted
              </code>{' '}
              response means it worked and &ldquo;Last push&rdquo; on this page
              should update.
            </p>
            <pre className="overflow-x-auto rounded-md border bg-background px-3 py-2 font-mono text-xs text-foreground">
{`curl -X POST https://<your-paperboy-address>/api/v1/ingest/claude-code \\
  -H "Authorization: Bearer <TOKEN>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "seven_day": { "used_percentage": 38, "resets_at": "2026-12-21T00:00:00Z" },
    "five_hour": { "used_percentage": 12, "resets_at": "2026-12-18T17:00:00Z" }
  }'`}
            </pre>
            <p>
              Send the percentage you have <em>used</em> (0&ndash;100), not the
              percentage left. <code>seven_day</code> is the weekly limit and{' '}
              <code>five_hour</code> is the 5-hour limit. You can send either
              one or both.
            </p>
          </div>

          <p>
            Once a push has arrived, open the layout editor and select a{' '}
            <strong>Gauge</strong> or <strong>Gauge sparkline</strong> widget.
            Set its <strong>Source</strong> to <strong>Claude Code</strong> and
            press <strong>Save settings</strong>. The gauge will then show the
            Claude Code weekly and 5-hour remaining limits.
          </p>

          <div className="flex flex-col gap-2">
            <h3 className="font-medium text-foreground">
              If something is not working
            </h3>
            <ul className="flex list-disc flex-col gap-1.5 pl-5">
              <li>
                <strong className="text-foreground">
                  Still says &ldquo;No pushes yet&rdquo;:
                </strong>{' '}
                the helper has not sent anything yet, or the computer cannot
                reach this paperboy server.
              </li>
              <li>
                <strong className="text-foreground">
                  401 Unauthorized:
                </strong>{' '}
                the token is missing, typed incorrectly, or has been revoked.
                Create a new token and update the helper.
              </li>
              <li>
                <strong className="text-foreground">
                  400 Bad Request:
                </strong>{' '}
                the JSON shape is wrong. It needs <code>seven_day</code> and/or{' '}
                <code>five_hour</code>, each with a numeric{' '}
                <code>used_percentage</code> and a date string{' '}
                <code>resets_at</code>.
              </li>
              <li>
                <strong className="text-foreground">
                  The gauge says &ldquo;no readings yet&rdquo;:
                </strong>{' '}
                either no push has succeeded yet, or the widget&rsquo;s{' '}
                <strong>Source</strong> is still set to Auto or OpenRouter.
              </li>
            </ul>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Create a computer token</CardTitle>
          <CardDescription>
            Each computer gets its own token. The token is shown only once after
            you create it, and paperboy stores only a hash of it.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <NewReporterForm />
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">
          Computers ({reporters.length})
        </h2>
        {reporters.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No reporter tokens yet. Create one above for each computer you use
            Claude Code on.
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
