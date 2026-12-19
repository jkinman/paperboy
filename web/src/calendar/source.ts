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
  credentials: [CALENDAR_URLS_ENV],
};

export type FetchIcs = (url: string) => Promise<string>;

export interface CalendarFetcherOptions {
  readonly urls: readonly string[];
  readonly fetchIcs?: FetchIcs;
  readonly days?: number;
}

export function createCalendarFetcher(options: CalendarFetcherOptions): SourceFetcher {
  const { urls, fetchIcs = fetchIcsOverHttp, days } = options;

  return async ({ settings, now }) => {
    if (urls.length === 0) {
      throw new Error(`${CALENDAR_URLS_ENV} is not set`);
    }
    const feeds = await Promise.all(
      urls.map(async (url) => ({ name: feedName(url), ics: await fetchIcs(url) })),
    );
    return buildAgenda({ feeds, timezone: settings.timezone, now, days });
  };
}

async function fetchIcsOverHttp(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`ICS fetch failed (${response.status}) for ${url}`);
  }
  return response.text();
}
