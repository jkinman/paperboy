import { SubmitButton } from '@/components/submit-button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import type { CalendarLinkView } from '@/calendar';

import { removeCalendarAction } from './actions';
import { AddCalendarForm } from './calendar-form';

export function CalendarsSection({
  calendars,
  envCount,
}: {
  readonly calendars: readonly CalendarLinkView[];
  readonly envCount: number;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Calendars</CardTitle>
        <CardDescription>
          Paste a calendar’s iCal (.ics) link. Every calendar here is merged
          into the one calendar widget. In Google Calendar, open Settings, pick
          the calendar, and copy “Secret address in iCal format”. Outlook and
          iCloud publish links work too.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <AddCalendarForm />
        {calendars.length === 0 ? (
          <p className="text-sm text-muted-foreground">No calendars added yet.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-md border">
            {calendars.map((calendar) => (
              <li
                key={calendar.id}
                className="flex items-center justify-between gap-4 px-4 py-3"
              >
                <div className="flex min-w-0 flex-col">
                  <span className="font-medium">{calendar.name}</span>
                  <span className="truncate font-mono text-xs text-muted-foreground">
                    {calendar.maskedUrl}
                  </span>
                </div>
                <form action={removeCalendarAction.bind(null, calendar.id)}>
                  <SubmitButton variant="outline" size="sm">
                    Remove
                  </SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        )}
        {envCount > 0 ? (
          <p className="text-sm text-muted-foreground">
            Plus {envCount} {envCount === 1 ? 'calendar' : 'calendars'} from
            PAPERBOY_ICS_URLS.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
