import { randomUUID } from 'node:crypto';

import { asc, eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { todoLinks, type TodoLinkKind } from '../db/schema';
import { DEFAULT_TODO_LINK_NAME } from './constants';
import { isSharedFetch, type FetchedText, type FetchText } from './source';

export const TODO_SHARE_ERROR =
  'Google would not share that sheet. In Sheets, click Share → General access → Anyone with the link (Viewer), then add it again.';

export interface TodoLink {
  readonly id: string;
  readonly name: string;
  readonly url: string;
  readonly kind: TodoLinkKind;
}

export interface TodoLinkView {
  readonly id: string;
  readonly name: string;
  readonly maskedUrl: string;
}

export type AddTodoLinkResult =
  | { readonly ok: true; readonly link: TodoLink; readonly message: string }
  | { readonly ok: false; readonly message: string };

export interface NormalisedTodoLink {
  readonly url: string;
  readonly kind: TodoLinkKind;
}

export async function listTodoLinks(db: Db): Promise<TodoLink[]> {
  const rows = await db
    .select()
    .from(todoLinks)
    .orderBy(asc(todoLinks.createdAt), asc(todoLinks.id));
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    url: row.url,
    kind: row.kind,
  }));
}

export async function listTodoLinkViews(db: Db): Promise<TodoLinkView[]> {
  return (await listTodoLinks(db)).map((link) => ({
    id: link.id,
    name: link.name,
    maskedUrl: maskTodoUrl(link.url),
  }));
}

export async function removeTodoLink(db: Db, id: string): Promise<boolean> {
  const removed = await db
    .delete(todoLinks)
    .where(eq(todoLinks.id, id))
    .returning({ id: todoLinks.id });
  return removed.length > 0;
}

export async function addTodoLink(
  db: Db,
  input: { readonly url: string; readonly name?: string },
  fetchText: FetchText,
  now: Date,
): Promise<AddTodoLinkResult> {
  const normalised = normaliseTodoUrl(input.url);
  if (normalised === null) {
    return {
      ok: false,
      message:
        'That does not look like a Google Docs or Sheets link. Paste the file’s share link from the browser’s address bar.',
    };
  }
  const existing = await listTodoLinks(db);
  if (existing.some((link) => link.url === normalised.url)) {
    return { ok: false, message: 'That link is already added.' };
  }

  let fetched: FetchedText;
  try {
    fetched = await fetchText(normalised.url);
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    return {
      ok: false,
      message: `Could not read that link: ${reason.replace(normalised.url, 'the link')}`,
    };
  }
  if (!isSharedFetch(fetched)) {
    return { ok: false, message: TODO_SHARE_ERROR };
  }
  if (fetched.body.trim() === '') {
    return { ok: false, message: 'That file is empty.' };
  }

  const name = input.name?.trim() || DEFAULT_TODO_LINK_NAME;
  const link: TodoLink = {
    id: `todo_${randomUUID()}`,
    name,
    url: normalised.url,
    kind: normalised.kind,
  };
  await db.insert(todoLinks).values({ ...link, createdAt: now });
  return { ok: true, link, message: `Added ${name}.` };
}

export function normaliseTodoUrl(raw: string): NormalisedTodoLink | null {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  if (parsed.hostname !== 'docs.google.com') {
    return null;
  }
  const segments = parsed.pathname.split('/').filter((part) => part !== '');
  if (segments[0] === 'spreadsheets') {
    return sheetLink(parsed, segments);
  }
  if (segments[0] === 'document') {
    return docLink(parsed, segments);
  }
  return null;
}

function sheetLink(parsed: URL, segments: readonly string[]): NormalisedTodoLink | null {
  if (segments[1] !== 'd') {
    return null;
  }
  if (segments[2] === 'e' && segments[3] !== undefined) {
    return { kind: 'sheet', url: publishedUrl('spreadsheets', parsed, segments[3], 'csv') };
  }
  if (segments[2] === undefined || segments[2] === '') {
    return null;
  }
  const gid = gidOf(parsed) ?? '0';
  return {
    kind: 'sheet',
    url: `https://docs.google.com/spreadsheets/d/${segments[2]}/export?format=csv&gid=${gid}`,
  };
}

function docLink(parsed: URL, segments: readonly string[]): NormalisedTodoLink | null {
  if (segments[1] !== 'd') {
    return null;
  }
  if (segments[2] === 'e' && segments[3] !== undefined) {
    return { kind: 'doc', url: publishedUrl('document', parsed, segments[3], 'txt') };
  }
  if (segments[2] === undefined || segments[2] === '') {
    return null;
  }
  return {
    kind: 'doc',
    url: `https://docs.google.com/document/d/${segments[2]}/export?format=txt`,
  };
}

function publishedUrl(
  kindPath: 'spreadsheets' | 'document',
  parsed: URL,
  pubId: string,
  output: string,
): string {
  const url = new URL(`https://docs.google.com/${kindPath}/d/e/${pubId}/pub`);
  const gid = gidOf(parsed);
  if (kindPath === 'spreadsheets' && gid !== null) {
    url.searchParams.set('gid', gid);
  }
  url.searchParams.set('output', output);
  return url.toString();
}

function gidOf(parsed: URL): string | null {
  const fromQuery = parsed.searchParams.get('gid');
  if (fromQuery !== null && fromQuery !== '') {
    return fromQuery;
  }
  const match = /(?:^|&)gid=([^&]+)/.exec(parsed.hash.replace(/^#/, ''));
  return match?.[1] ?? null;
}

export function maskTodoUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname;
    const tail = path.length > 12 ? `…${path.slice(-8)}` : path;
    return `${parsed.host}${tail}`;
  } catch {
    return '…';
  }
}
