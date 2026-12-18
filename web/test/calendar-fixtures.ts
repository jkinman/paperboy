/**
 * Fixed data for the calendar golden frames (web/SPEC.md, Testing Decisions →
 * Seam 2). The agendas are built from the recorded ICS fixtures through the same
 * `buildAgenda` seam the source uses, at a frozen instant, so the frames are
 * deterministic and review what a real calendar renders.
 */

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

/** Thursday 15 January 2026, the day the busy fixture is built around. */
const NOW = new Date('2026-01-15T07:00:00Z');
const LONDON = 'Europe/London';

/** A busy agenda: work and home events over today and the next days. */
export const busyAgenda: CalendarAgenda = buildAgenda({
  feeds: [
    { name: 'Work', ics: workIcs },
    { name: 'Home', ics: homeIcs },
  ],
  timezone: LONDON,
  now: NOW,
});

/** An agenda with no calendars: the same days, all empty. */
export const emptyAgenda: CalendarAgenda = buildAgenda({
  feeds: [],
  timezone: LONDON,
  now: NOW,
});

/** The agenda widget filling the 800×480 panel. */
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

/** The widget data the frame's inputs carry: the stored calendar source value. */
export function calendarData(agenda: CalendarAgenda): WidgetData {
  return { sources: { calendar: agenda } };
}
