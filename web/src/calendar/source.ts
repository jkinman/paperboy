import type { SourceFetcher } from '../api/deps';
import type { SourceDefinition } from '../sources/registry';
import { buildAgenda } from './agenda';
import {
  CALENDAR_INTERVAL_MS,
  CALENDAR_SOURCE_ID,
  CALENDAR_URLS_ENV,
} from './constants';
import { feedName } from './urls';

export const calendarSource: SourceDefinition = {
  id: CALENDAR_SOURCE_ID,
  intervalMs: CALENDAR_INTERVAL_MS,
};

export type FetchIcs = (url: string) => Promise<string>;

export interface CalendarFetcherOptions {
  readonly urls: readonly string[];
  readonly loadLinks?: () => Promise<readonly { readonly name: string; readonly url: string }[]>;
  readonly fetchIcs?: FetchIcs;
  readonly days?: number;
}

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
