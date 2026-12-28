import { readFileSync } from 'node:fs';

import { PANEL_HEIGHT, PANEL_WIDTH } from 'protocol';

import { buildAgenda, type CalendarAgenda } from '../src/calendar';
import { calendarWidget, type Layout, type WidgetData } from '../src/rendering';

const workIcs = readFileSync(
  new URL('./fixtures/calendars/work.ics', import.meta.url),
  'utf8',
);
const homeIcs = readFileSync(
  new URL('./fixtures/calendars/home.ics', import.meta.url),
  'utf8',
);

const NOW = new Date('2026-01-15T07:00:00Z');
const LONDON = 'Europe/London';

export const busyAgenda: CalendarAgenda = buildAgenda({
  feeds: [
    { name: 'Work', ics: workIcs },
    { name: 'Home', ics: homeIcs },
  ],
  timezone: LONDON,
  now: NOW,
});

export const emptyAgenda: CalendarAgenda = buildAgenda({
  feeds: [],
  timezone: LONDON,
  now: NOW,
});

export const calendarLayout: Layout = {
  id: 'calendar',
  widgets: [
    {
      id: 'calendar',
      widget: calendarWidget,
      box: { x: 0, y: 0, w: PANEL_WIDTH, h: PANEL_HEIGHT },
    },
  ],
};

export function calendarData(agenda: CalendarAgenda): WidgetData {
  return { sources: { calendar: agenda } };
}
