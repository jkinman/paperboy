/**
 * The Sources page (web/SPEC.md → Dashboard screens → Sources).
 *
 * One screen of the dashboard: every source the server knows about, its last
 * fetch and last error, a sample of the data it last returned, and which of its
 * credentials are missing — so a feed can be fixed without reading logs. The
 * OpenRouter activity source (#85) gets a per-model spend table where the raw
 * sample would be. It reads through the source status module; there is nothing
 * to edit here yet.
 */

import { DashboardShell } from '@/components/dashboard-shell';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { runtimeDeps } from '@/api/runtime';
import {
  CLAUDE_CODE_OAUTH_TOKEN,
  CLAUDE_CODE_SOURCE_ID,
} from '@/sources/claude-code';
import {
  isOpenRouterActivity,
  OPENROUTER_ACTIVITY_SOURCE_ID,
  type OpenRouterActivity,
} from '@/sources/openrouter-activity';
import { listSourceStatuses, type SourceStatus } from '@/sources/status';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Sources · paperboy' };

export default async function SourcesPage() {
  const { db, sources } = await runtimeDeps();
  const statuses = await listSourceStatuses(db, sources, process.env);

  return (
    <DashboardShell title="Sources">
      <ClaudeSetupCard
        status={statuses.find((status) => status.id === CLAUDE_CODE_SOURCE_ID)}
      />

      <Card>
        <CardHeader>
          <CardTitle>Sources ({statuses.length})</CardTitle>
          <CardDescription>
            Each source&rsquo;s last fetch, last error and sample data. Credentials
            live in Doppler; a missing one is flagged here.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {statuses.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No sources are registered yet.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {statuses.map((status) => (
                <SourceRow key={status.id} status={status} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </DashboardShell>
  );
}

/**
 * How to connect Claude plan usage: one token from `claude setup-token`, kept in
 * Doppler. The server does the rest, so the steps stay short.
 */
function ClaudeSetupCard({ status }: { readonly status?: SourceStatus }) {
  const connected =
    status !== undefined &&
    status.missingCredentials.length === 0 &&
    status.lastFetchedAt !== null &&
    status.lastError === null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Claude plan usage</CardTitle>
        <CardDescription>
          {connected
            ? `Connected. Last checked ${formatInstant(status.lastFetchedAt)}.`
            : 'Show your Claude 5-hour and weekly limits on a Gauge widget. Paperboy checks them every 5 minutes, covering everywhere you use Claude.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm text-muted-foreground">
          <li>
            On any computer with Claude Code, run{' '}
            <code className="rounded bg-muted px-1 py-0.5 text-xs text-foreground">
              claude setup-token
            </code>{' '}
            and sign in. It prints a token that lasts a year.
          </li>
          <li>
            Add it to Doppler as{' '}
            <code className="rounded bg-muted px-1 py-0.5 text-xs text-foreground">
              {CLAUDE_CODE_OAUTH_TOKEN}
            </code>{' '}
            and redeploy.
          </li>
          <li>
            In the layout editor, set a Gauge widget&rsquo;s{' '}
            <strong className="text-foreground">Source</strong> to{' '}
            <strong className="text-foreground">Claude</strong>.
          </li>
        </ol>
      </CardContent>
    </Card>
  );
}

/** One source: its cadence, last fetch, last error and sample. */
function SourceRow({ status }: { readonly status: SourceStatus }) {
  return (
    <li className="flex flex-col gap-2 rounded-lg border p-4">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
        <span className="font-mono font-medium">{status.id}</span>
        <span className="text-sm text-muted-foreground">
          {formatInterval(status)}
        </span>
      </div>

      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
        <div className="flex gap-2">
          <dt className="text-muted-foreground">Last fetch</dt>
          <dd>{formatInstant(status.lastFetchedAt)}</dd>
        </div>
        <div className="flex gap-2">
          <dt className="text-muted-foreground">Credentials</dt>
          <dd>
            {status.missingCredentials.length === 0
              ? 'present'
              : `missing ${status.missingCredentials.join(', ')}`}
          </dd>
        </div>
      </dl>

      {status.lastError === null ? null : (
        <p className="text-sm text-destructive">
          {status.lastError}
          {status.lastErrorAt ? ` (${formatInstant(status.lastErrorAt)})` : ''}
        </p>
      )}

      {isOpenRouterActivity(status.sample) ? (
        <OpenRouterModelsTable activity={status.sample} />
      ) : (
        <div className="flex flex-col gap-1">
          <span className="text-sm text-muted-foreground">Sample</span>
          <pre className="max-h-40 overflow-auto rounded-md bg-muted px-3 py-2 text-xs">
            {status.sample === null
              ? 'no data yet'
              : JSON.stringify(status.sample, null, 2)}
          </pre>
        </div>
      )}
    </li>
  );
}

/** The per-model spend table: one row per model, under OpenRouter. */
function OpenRouterModelsTable({
  activity,
}: {
  readonly activity: OpenRouterActivity;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">
        Per-model spend · this week {formatUsd(activity.totalThisWeek)} (
        {activity.models.length} models)
      </span>
      <div className="overflow-auto rounded-md border">
        <table className="w-full text-left text-xs">
          <thead className="bg-muted text-muted-foreground">
            <tr>
              <th className="px-3 py-2 font-medium">Model</th>
              <th className="px-3 py-2 font-medium">Provider</th>
              <th className="px-3 py-2 text-right font-medium">Share</th>
              <th className="px-3 py-2 text-right font-medium">This week</th>
              <th className="px-3 py-2 text-right font-medium">30-day</th>
              <th className="px-3 py-2 text-right font-medium">Requests</th>
            </tr>
          </thead>
          <tbody>
            {activity.models.map((model) => (
              <tr key={model.model} className="border-t">
                <td className="px-3 py-2 font-mono">{model.model}</td>
                <td className="px-3 py-2">{model.provider}</td>
                <td className="px-3 py-2 text-right">
                  {Math.round(model.share * 100)}%
                </td>
                <td className="px-3 py-2 text-right">
                  {formatUsd(model.spendThisWeek)}
                </td>
                <td className="px-3 py-2 text-right">{formatUsd(model.spend)}</td>
                <td className="px-3 py-2 text-right">{model.requests}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** `12.3` → `$12.30`. */
function formatUsd(value: number): string {
  return `$${value.toFixed(2)}`;
}

/** `push-fed`, or the refresh cadence in words. */
function formatInterval(status: SourceStatus): string {
  if (status.pushFed || status.intervalMs === null) {
    return 'push-fed';
  }
  const minutes = Math.round(status.intervalMs / 60_000);
  if (minutes < 60) {
    return minutes === 1 ? 'every minute' : `every ${minutes} min`;
  }
  const hours = Math.round(minutes / 60);
  return hours === 1 ? 'hourly' : `every ${hours} h`;
}

/** `YYYY-MM-DD HH:MM UTC`, or `never`. */
function formatInstant(at: Date | null): string {
  if (at === null) {
    return 'never';
  }
  const iso = at.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}
