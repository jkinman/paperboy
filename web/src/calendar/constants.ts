/**
 * The calendar's fixed constants (web/SPEC.md → Widgets → calendar, ticket #21).
 *
 * The source id keys the registry and the frame's widget data; the interval is
 * how often the private ICS URLs are re-fetched; the environment variable is
 * the Doppler secret that holds them.
 */

/** The source id the fetcher and the widget are keyed by. */
export const CALENDAR_SOURCE_ID = 'calendar';

/** The Doppler secret holding the private ICS URLs (comma- or newline-separated). */
export const CALENDAR_URLS_ENV = 'PAPERBOY_ICS_URLS';

/** How often the ICS URLs are re-fetched; the agenda tracks "today". */
export const CALENDAR_INTERVAL_MS = 15 * 60_000;

/** How many days the agenda covers: today plus the next few. */
export const DEFAULT_AGENDA_DAYS = 4;
