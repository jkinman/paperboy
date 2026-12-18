/**
 * The Schedules screen (web/SPEC.md → Dashboard screens → Schedules).
 *
 * Schedules select a rotation by time and day ("weekdays 08–18 → Work"), and
 * quiet hours show a night layout and rest the panel until they end. Both are
 * evaluated in the Settings timezone. The page reads the database through the
 * dashboard's schedules module; every change goes through its server actions and
 * revalidates this page.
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
import { listLayoutOptions, listRotations } from '@/dashboard/rotations';
import {
  formatTimeOfDay,
  listQuietHoursViews,
  listScheduleViews,
  type QuietHoursView,
  type ScheduleView,
} from '@/dashboard/schedules';
import { WEEKDAY_LABELS } from '@/schedule';
import { readSettings } from '@/settings/settings';

import {
  createQuietHoursAction,
  createScheduleAction,
  removeQuietHoursAction,
  removeScheduleAction,
} from './actions';

export const dynamic = 'force-dynamic';

export const metadata = { title: 'Schedules · paperboy' };

export default async function SchedulesPage() {
  const { db } = await runtimeDeps();
  const [schedules, quietHours, rotations, layouts, settings] =
    await Promise.all([
      listScheduleViews(db),
      listQuietHoursViews(db),
      listRotations(db),
      listLayoutOptions(db),
      // Schedules and quiet hours are evaluated in this timezone.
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

      <Card>
        <CardHeader>
          <CardTitle>New quiet hours</CardTitle>
          <CardDescription>
            Show a night layout and sleep the device until the window ends, e.g.
            every day 22:00–07:00. Buttons still work and the previous state
            resumes afterwards.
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

/** Weekday checkboxes shared by both forms; all seven start unticked. */
function DaysField({ idPrefix }: { readonly idPrefix: string }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium">Days</legend>
      <div className="flex flex-wrap gap-3">
        {WEEKDAY_LABELS.map((label, day) => (
          <label key={label} className="flex items-center gap-1 text-sm">
            <input
              type="checkbox"
              name="days"
              value={day}
              id={`${idPrefix}-day-${day}`}
              className="size-4"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Start and end `<input type="time">` fields shared by both forms. */
function WindowFields({ idPrefix }: { readonly idPrefix: string }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${idPrefix}-start`}>Start</Label>
        <Input
          id={`${idPrefix}-start`}
          name="startMinute"
          type="time"
          defaultValue="08:00"
          required
        />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`${idPrefix}-end`}>End</Label>
        <Input
          id={`${idPrefix}-end`}
          name="endMinute"
          type="time"
          defaultValue="18:00"
          required
        />
      </div>
    </div>
  );
}

/** One schedule: what it selects, when it runs and a remove control. */
function ScheduleCard({ schedule }: { readonly schedule: ScheduleView }) {
  return (
    <Card>
      <CardHeader className="gap-2">
        <CardTitle>{schedule.name}</CardTitle>
        <CardDescription>
          {describeWindow(schedule)} → {schedule.rotationName}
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

/** One quiet-hours window: its night layout, when it runs and a remove control. */
function QuietHoursCard({ quiet }: { readonly quiet: QuietHoursView }) {
  return (
    <Card>
      <CardHeader className="gap-2">
        <CardTitle>{quiet.name}</CardTitle>
        <CardDescription>
          {describeWindow(quiet)} → {quiet.layoutName}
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

/** "Mon–Fri 08:00–18:00", or every day when all seven are ticked. */
function describeWindow(window: {
  readonly days: number;
  readonly startMinute: number;
  readonly endMinute: number;
}): string {
  const days = WEEKDAY_LABELS.filter(
    (_label, day) => (window.days & (1 << day)) !== 0,
  );
  const dayLabel =
    days.length === 7 ? 'Every day' : days.length === 0 ? 'No days' : days.join(', ');
  return `${dayLabel} ${formatTimeOfDay(window.startMinute)}–${formatTimeOfDay(
    window.endMinute,
  )}`;
}
