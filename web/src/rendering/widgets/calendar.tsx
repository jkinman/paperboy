/**
 * The calendar widget (web/SPEC.md → Widgets → calendar: "Agenda for today and
 * the next few days").
 *
 * A pure function of the agenda the calendar source stored: the module that
 * fetched and merged the ICS feeds already built the days, ordered the events
 * and put their times in the Settings timezone, so this only lays that out. No
 * clock, no fetching, no locale — the same data renders the same pixels.
 */

import { CALENDAR_SOURCE_ID } from '../../calendar/constants';
import type { AgendaDay, AgendaEvent, CalendarAgenda } from '../../calendar';
import type { Widget, WidgetData } from '../types';

/** The muted gray the 4-gray panel resolves to level 1, not level 3. */
const MUTED = '#555555';

export const calendarWidget: Widget = (data) => {
  const agenda = readAgenda(data);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        padding: 24,
        gap: 12,
        backgroundColor: '#ffffff',
        color: '#000000',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
        }}
      >
        <span style={{ fontSize: 30, fontWeight: 600, lineHeight: 1 }}>Agenda</span>
        {agenda === null ? null : (
          <span style={{ fontSize: 18, color: MUTED }}>{agenda.timezone}</span>
        )}
      </div>

      {agenda === null ? (
        <span style={{ fontSize: 20, color: MUTED }}>No calendar configured</span>
      ) : (
        agenda.days.map((day) => <Day key={day.date} day={day} />)
      )}
    </div>
  );
};

/** One day: its label and its events, or a quiet "No events". */
function Day({ day }: { readonly day: AgendaDay }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span style={{ fontSize: 20, fontWeight: 600 }}>{day.label}</span>
      {day.events.length === 0 ? (
        <span style={{ fontSize: 18, color: MUTED }}>No events</span>
      ) : (
        day.events.map((event, index) => (
          <EventRow key={`${event.date}-${index}`} event={event} />
        ))
      )}
    </div>
  );
}

/** One event: its time, then its title, with the calendar it came from. */
function EventRow({ event }: { readonly event: AgendaEvent }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: 10,
      }}
    >
      <span style={{ width: 92, fontSize: 19, fontWeight: 600 }}>{event.time}</span>
      <span style={{ flexGrow: 1, flexShrink: 1, fontSize: 19 }}>
        {event.title}
      </span>
      <span style={{ fontSize: 17, color: MUTED }}>{event.calendar}</span>
    </div>
  );
}

/** The agenda the calendar source stored, or null when none has run yet. */
function readAgenda(data: WidgetData): CalendarAgenda | null {
  const sources = (data as Record<string, unknown>).sources;
  if (typeof sources !== 'object' || sources === null) {
    return null;
  }
  const value = (sources as Record<string, unknown>)[CALENDAR_SOURCE_ID];
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const agenda = value as CalendarAgenda;
  return Array.isArray(agenda.days) ? agenda : null;
}
