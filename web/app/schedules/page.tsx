/**
 * The Schedules screen (web/SPEC.md → Dashboard screens → Schedules).
 *
 * Schedules select a rotation by time and day ("weekdays 08–18 → Work"). They
 * are evaluated in the Settings timezone. The page reads the database through
 * the dashboard's schedules module; every change goes through its server
 * actions and revalidates this page. Quiet hours live on the Settings screen.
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
import { DaysField, WindowFields } from '@/components/time-window-fields';
import { listRotations } from '@/dashboard/rotations';
import {
  describeTimeWindow,
  listScheduleViews,
  type ScheduleView,
} from '@/dashboard/schedules';
import { readSettings } from '@/settings/settings';

import { createScheduleAction, removeScheduleAction } from './actions';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Schedules · paperboy' };

export default async function SchedulesPage() {
  const { db } = await runtimeDeps();
  const [schedules, rotations, settings] = await Promise.all([
    listScheduleViews(db),
    listRotations(db),
    // Schedules are evaluated in this timezone.
    readSettings(db),
  ]);

  return (
    <DashboardShell title="Schedules">
      <p className="text-sm text-muted-foreground">
        Rules are evaluated in{' '}
        <span className="font-medium">{settings.timezone}</span>, set on the
        Settings page.
      </p>

      <Card>
        <CardHeader>
          <CardTitle>New schedule</CardTitle>
          <CardDescription>
            Pick a rotation for a time of day, e.g. weekdays 08:00–18:00 → Work.
            A switch starts on that rotation&rsquo;s first layout.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {rotations.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No rotations yet. Create one on the Rotations page first.
            </p>
          ) : (
            <form action={createScheduleAction} className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="schedule-name">Name</Label>
                <Input
                  id="schedule-name"
                  name="name"
                  placeholder="Weekdays"
                  required
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="schedule-rotation">Rotation</Label>
                <select
                  id="schedule-rotation"
                  name="rotationId"
                  className="h-9 rounded-md border bg-transparent px-3 text-sm"
                  required
                >
                  {rotations.map((rotation) => (
                    <option key={rotation.id} value={rotation.id}>
                      {rotation.name}
                    </option>
                  ))}
                </select>
              </div>
              <DaysField idPrefix="schedule" />
              <WindowFields idPrefix="schedule" />
              <Button type="submit" className="self-start">
                Create schedule
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <section className="flex flex-col gap-3">
        <h2 className="text-base font-semibold">
          Schedules ({schedules.length})
        </h2>
        {schedules.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No schedules yet. Add one above.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {schedules.map((schedule) => (
              <li key={schedule.id}>
                <ScheduleCard schedule={schedule} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </DashboardShell>
  );
}

/** One schedule: what it selects, when it runs and a remove control. */
function ScheduleCard({ schedule }: { readonly schedule: ScheduleView }) {
  return (
    <Card>
      <CardHeader className="gap-2">
        <CardTitle>{schedule.name}</CardTitle>
        <CardDescription>
          {describeTimeWindow(schedule)} → {schedule.rotationName}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={removeScheduleAction.bind(null, schedule.id)}>
          <Button type="submit" variant="outline" size="sm">
            Remove
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
