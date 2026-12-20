/**
 * The calendar source (web/SPEC.md → Modules → Source registry; → Widgets →
 * calendar). Its fetcher reads each private ICS URL, merges them into one
 * agenda in the Settings timezone and returns it; the cron stores it as the
 * source's last good value. A URL that fails rejects the whole fetch, so the
 * previous agenda is kept and the Sources page shows the error.
 */

import type { SourceFetcher } from '../api/deps';
import type { SourceDefinition } from '../sources/registry';
import { buildAgenda } from './agenda';
import {
  CALENDAR_INTERVAL_MS,
  CALENDAR_SOURCE_ID,
  CALENDAR_URLS_ENV,
} from './constants';
import { feedName } from './urls';

/** The registry entry: the calendar refreshes every 15 minutes. */
export const calendarSource: SourceDefinition = {
  id: CALENDAR_SOURCE_ID,
  intervalMs: CALENDAR_INTERVAL_MS,
};

/** Fetches one ICS URL's text; injected so tests never touch the network. */
export type FetchIcs = (url: string) => Promise<string>;

export interface CalendarFetcherOptions {
  /** The private ICS URLs (from `PAPERBOY_ICS_URLS`). */
  readonly urls: readonly string[];
  readonly loadLinks?: () => Promise<readonly { readonly name: string; readonly url: string }[]>;
  /** How to read a URL; defaults to `fetch`. */
  readonly fetchIcs?: FetchIcs;
  /** How many days to cover; defaults to {@link DEFAULT_AGENDA_DAYS}. */
  readonly days?: number;
}

/** Builds the calendar's fetcher, merging every URL into one agenda. */
export function createCalendarFetcher(options: CalendarFetcherOptions): SourceFetcher {
  const { urls, loadLinks, fetchIcs = fetchIcsOverHttp, days } = options;

  return async ({ settings, now }) => {
    const links = [
      ...((await loadLinks?.()) ?? []),
      ...urls.map((url) => ({ name: feedName(url), url })),
    ].filter((link, index, all) => all.findIndex((other) => other.url === link.url) === index);
    if (links.length === 0) {
      throw new Error(
        `No calendars yet: add a calendar link on the Settings page (or set ${CALENDAR_URLS_ENV})`,
      );
    }
    const feeds = await Promise.all(
      links.map(async (link) => {
        try {
          return { name: link.name, ics: await fetchIcs(link.url) };
        } catch (cause) {
          const reason = cause instanceof Error ? cause.message : String(cause);
          throw new Error(`${link.name}: ${reason.replace(link.url, 'calendar link')}`);
        }
      }),
    );
    return buildAgenda({ feeds, timezone: settings.timezone, now, days });
  };
}

export async function fetchIcsOverHttp(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`ICS fetch failed (${response.status})`);
  }
  return response.text();
}
