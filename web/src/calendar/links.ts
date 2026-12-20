import { randomUUID } from 'node:crypto';

import { asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { calendarLinks } from '../db/schema';
import type { FetchIcs } from './source';
import { feedName } from './urls';

export interface CalendarLink {
  readonly id: string;
  readonly name: string;
  readonly url: string;
}

export interface CalendarLinkView {
  readonly id: string;
  readonly name: string;
  readonly maskedUrl: string;
}

export type AddCalendarLinkResult =
  | { readonly ok: true; readonly link: CalendarLink; readonly message: string }
  | { readonly ok: false; readonly message: string };

export async function listCalendarLinks(db: Db): Promise<CalendarLink[]> {
  const rows = await db
    .select()
    .from(calendarLinks)
    .orderBy(asc(calendarLinks.createdAt), asc(calendarLinks.id));
  return rows.map((row) => ({ id: row.id, name: row.name, url: row.url }));
}

export async function listCalendarLinkViews(db: Db): Promise<CalendarLinkView[]> {
  return (await listCalendarLinks(db)).map((link) => ({
    id: link.id,
    name: link.name,
    maskedUrl: maskCalendarUrl(link.url),
  }));
}

export async function removeCalendarLink(db: Db, id: string): Promise<boolean> {
  const removed = await db
    .delete(calendarLinks)
    .where(eq(calendarLinks.id, id))
    .returning({ id: calendarLinks.id });
  return removed.length > 0;
}

export async function addCalendarLink(
  db: Db,
  input: { readonly url: string; readonly name?: string },
  fetchIcs: FetchIcs,
  now: Date,
): Promise<AddCalendarLinkResult> {
  const url = normaliseCalendarUrl(input.url);
  if (url === null) {
    return {
      ok: false,
      message: 'That does not look like a calendar link. Paste an address that starts with https:// or webcal://.',
    };
  }
  const existing = await listCalendarLinks(db);
  if (existing.some((link) => link.url === url)) {
    return { ok: false, message: 'That calendar is already added.' };
  }

  let ics: string;
  try {
    ics = await fetchIcs(url);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return {
      ok: false,
      message: `Could not read that calendar link: ${reason.replace(url, 'the link')}`,
    };
  }
  if (!ics.includes('BEGIN:VCALENDAR')) {
    return {
      ok: false,
      message: 'That link did not return a calendar. Use the iCal (.ics) address, such as Google Calendar’s “Secret address in iCal format”.',
    };
  }

  const name = input.name?.trim() || calendarNameOf(ics) || feedName(url);
  const link: CalendarLink = { id: `cal_${randomUUID()}`, name, url };
  await db.insert(calendarLinks).values({ ...link, createdAt: now });
  return { ok: true, link, message: `Added ${name}.` };
}

export function normaliseCalendarUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  const withScheme = trimmed.replace(/^webcals?:\/\//i, 'https://');
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  return parsed.toString();
}

export function calendarNameOf(ics: string): string | null {
  const match = /^X-WR-CALNAME(?:;[^:\r\n]*)?:(.*)$/m.exec(ics);
  const name = match?.[1]?.trim().replace(/\\([,;\\])/g, '$1');
  return name === undefined || name === '' ? null : name;
}

export function maskCalendarUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname;
    const tail = path.length > 12 ? `…${path.slice(-8)}` : path;
    return `${parsed.host}${tail}`;
  } catch {
    return '…';
  }
}
