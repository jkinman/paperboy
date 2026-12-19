/**
 * The Settings screen's quiet-hours management: a server-rendered form to add
 * a window and a card per existing window with a remove control. Submits to the
 * Settings page's server actions, which revalidate `/settings`.
 */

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
import type { LayoutOption } from '@/dashboard/layouts';
import {
  describeTimeWindow,
  type QuietHoursView,
} from '@/dashboard/quiet-hours';

import { createQuietHoursAction, removeQuietHoursAction } from './actions';

export function QuietHoursSection({
  quietHours,
  layouts,
}: {
  readonly quietHours: readonly QuietHoursView[];
  readonly layouts: readonly LayoutOption[];
}) {
  return (
    <>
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
                <Input id="quiet-name" name="name" placeholder="Night" />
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
    </>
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
