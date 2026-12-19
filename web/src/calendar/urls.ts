import { CALENDAR_URLS_ENV } from './constants';

export function parseIcsUrls(value: string | undefined): string[] {
  if (value === undefined) {
    return [];
  }
  return value
    .split(/[\s,]+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function feedName(url: string): string {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

export { CALENDAR_URLS_ENV };
