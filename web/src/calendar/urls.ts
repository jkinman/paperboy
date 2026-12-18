/**
 * Reading the calendar's ICS URLs from configuration (web/SPEC.md → Widgets →
 * calendar; the Doppler secret `PAPERBOY_ICS_URLS`). URLs may be separated by
 * commas or whitespace, so a Doppler value stays readable on one line or many.
 */

import { CALENDAR_URLS_ENV } from './constants';

/** Splits a `PAPERBOY_ICS_URLS` value into its URLs, dropping blanks. */
export function parseIcsUrls(value: string | undefined): string[] {
  if (value === undefined) {
    return [];
  }
  return value
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/** A short display name for a feed, from its URL's host. */
export function feedName(url: string): string {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

export { CALENDAR_URLS_ENV };
