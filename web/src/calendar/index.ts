/**
 * The calendar module (web/SPEC.md → Widgets → calendar; ticket #21).
 *
 * One seam, {@link buildAgenda}: recorded ICS text plus the Settings timezone in,
 * a render-ready agenda out — merged across calendars, ordered, and shown in the
 * owner's timezone across DST. The source that fetches the private ICS URLs and
 * the widget that renders the agenda both build on it.
 */

export {
  buildAgenda,
  type AgendaDay,
  type AgendaEvent,
  type BuildAgendaInput,
  type CalendarAgenda,
  type CalendarFeed,
} from './agenda';
export {
  CALENDAR_INTERVAL_MS,
  CALENDAR_SOURCE_ID,
  CALENDAR_URLS_ENV,
  DEFAULT_AGENDA_DAYS,
} from './constants';
export {
  addCalendarLink,
  calendarNameOf,
  listCalendarLinks,
  listCalendarLinkViews,
  maskCalendarUrl,
  normaliseCalendarUrl,
  removeCalendarLink,
  type AddCalendarLinkResult,
  type CalendarLink,
  type CalendarLinkView,
} from './links';
export {
  calendarSource,
  createCalendarFetcher,
  fetchIcsOverHttp,
  type CalendarFetcherOptions,
  type FetchIcs,
} from './source';
export { feedName, parseIcsUrls } from './urls';
