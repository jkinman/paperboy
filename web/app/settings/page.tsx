/**
 * The Settings page (web/SPEC.md → Dashboard screens → Settings).
 *
 * One screen of the dashboard: timezone, units, weather location, weekly
 * budgets and quiet hours. It reads the stored settings and hands them to the
 * form, whose save runs in the `saveSettingsAction` server action; sources and
 * widgets read the same values through the settings store. Quiet hours are
 * server-rendered cards and forms beside the form, backed by the dashboard's
 * quiet-hours module and the Settings page's server actions.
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DaysField, WindowFields } from '@/components/time-window-fields';
import { runtimeDeps } from '@/api/runtime';
import { listLayoutOptions } from '@/dashboard/rotations';
import {
  describeTimeWindow,
  listQuietHoursViews,
  type QuietHoursView,
} from '@/dashboard/schedules';
import { readSettings } from '@/settings/settings';

import {
  createQuietHoursAction,
  removeQuietHoursAction,
} from './actions';
import { SettingsForm } from './settings-form';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Settings · paperboy' };

export default async function SettingsPage() {
  const { db } = await runtimeDeps();
  const [settings, quietHours, layouts] = await Promise.all([
    readSettings(db),
    listQuietHoursViews(db),
    listLayoutOptions(db),
  ]);

  return (
    <DashboardShell title="Settings">
      <Card>
        <CardHeader>
          <CardTitle>Display settings</CardTitle>
          <CardDescription>
            Timezone, units, weather location and weekly budgets. Sources and
            widgets read these.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SettingsForm settings={settings} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>New quiet hours</CardTitle>
          <CardDescription>
            Show a night layout and sleep the device until the window ends, e.g.
            every day 22:00–07:00 in the timezone above. The night layout
            overlays the device without changing its layouts, current layout or
            mode; buttons still work and the previous layout and mode resume
            afterwards.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {layouts.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No layouts yet. Create one in the layout editor first.
            </p>
          ) : (
            <form
              action={createQuietHoursAction}
              className="flex flex-col gap-4"
            >
              <div className="flex flex-col gap-2">
                <Label htmlFor="quiet-name">Name</Label>
                <Input
                  id="quiet-name"
                  name="name"
                  placeholder="Night"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="quiet-layout">Night layout</Label>
                <select
                  id="quiet-layout"
                  name="layoutId"
                  className="h-9 rounded-md border bg-transparent px-3 text-sm"
                  required
                >
                  {layouts.map((layout) => (
                    <option key={layout.id} value={layout.id}>
                      {layout.name}
                    </option>
                  ))}
                </select>
              </div>
              <DaysField idPrefix="quiet" />
              <WindowFields idPrefix="quiet" />
              <Button type="submit" className="self-start">
                Add quiet hours
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">
          Quiet hours ({quietHours.length})
        </h2>
        {quietHours.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No quiet hours. Add one above.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {quietHours.map((rule) => (
              <li key={rule.id}>
                <QuietHoursCard quiet={rule} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </DashboardShell>
  );
}

/** One quiet-hours window: its night layout, when it runs and a remove control. */
function QuietHoursCard({ quiet }: { readonly quiet: QuietHoursView }) {
  return (
    <Card>
      <CardHeader className="gap-2">
        <CardTitle>{quiet.name}</CardTitle>
        <CardDescription>
          {describeTimeWindow(quiet)} → {quiet.layoutName}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={removeQuietHoursAction.bind(null, quiet.id)}>
          <Button type="submit" variant="outline" size="sm">
            Remove
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
