import { createHash } from 'node:crypto';

import { z } from 'zod';

import type { SourceFetcher } from '../api/deps';
import { dateKeyIn } from '../calendar/timezone';
import type { SourceDefinition } from '../sources/registry';
import {
  OPENROUTER_API_KEY_ENV,
  TODO_COMPLETIONS_URL,
  TODO_INTERVAL_MS,
  TODO_MODEL,
  TODO_SOURCE_ID,
  TODO_TEXT_LIMIT,
} from './constants';
import { documentHtmlToText } from './html';
import { normaliseTodoUrl } from './links';

export const TODO_SHARE_ERROR =
  'Google would not share this document. In Google Docs or Sheets click Share → General access → Anyone with the link (Viewer).';

export const todoItemSchema = z.object({
  text: z.string(),
  detail: z.string().nullable(),
  tag: z.string().nullable(),
  who: z.string().nullable(),
  due: z.string().nullable(),
  done: z.boolean(),
});

export const todoSectionSchema = z.object({
  name: z.string(),
  items: z.array(todoItemSchema),
});

export const todoCompletionSchema = z.object({
  title: z.string(),
  summary: z.string(),
  sections: z.array(todoSectionSchema),
});

export const todoDocumentSchema = z.object({
  url: z.string(),
  hash: z.string(),
  title: z.string(),
  summary: z.string(),
  sections: z.array(todoSectionSchema),
  error: z.string().nullable(),
});

export const todoDataSchema = z.object({
  documents: z.array(todoDocumentSchema),
});

export type TodoItem = z.infer<typeof todoItemSchema>;

export type TodoSection = z.infer<typeof todoSectionSchema>;

export type TodoDocumentEntry = z.infer<typeof todoDocumentSchema>;

export type TodoData = z.infer<typeof todoDataSchema>;

export interface FetchedText {
  readonly url?: string;
  readonly status: number;
  readonly contentType: string | null;
  readonly body: string;
}

export type FetchText = (url: string) => Promise<FetchedText>;

export interface TodoDocument {
  readonly name: string;
  readonly text: string;
}

export interface TodoCompletionInput {
  readonly apiKey: string;
  readonly timezone: string;
  readonly today: string;
  readonly documents: readonly TodoDocument[];
  readonly signal?: AbortSignal;
}

export type CompleteTodo = (input: TodoCompletionInput) => Promise<unknown>;

export interface TodoFetcherOptions {
  readonly apiKey?: string;
  readonly loadUrls?: () => Promise<readonly string[]>;
  readonly fetchText?: FetchText;
  readonly complete?: CompleteTodo;
}

export function createTodoFetcher(options: TodoFetcherOptions = {}): SourceFetcher {
  const {
    apiKey,
    loadUrls,
    fetchText = fetchTextOverHttp,
    complete = completeTodoOverOpenRouter,
  } = options;

  return async ({ settings, now, previous, signal }) => {
    const urls = (await loadUrls?.()) ?? [];
    const cached = new Map(
      (isTodoData(previous) ? previous.documents : []).map((entry) => [
        entry.url,
        entry,
      ]),
    );

    const documents = await Promise.all(
      urls.map(async (url): Promise<TodoDocumentEntry> => {
        const previousEntry = cached.get(url);
        let text: string;
        try {
          const fetched = await fetchText(url);
          if (!isSharedFetch(fetched)) {
            return failedDocument(previousEntry, url, TODO_SHARE_ERROR);
          }
          text = cutToLimit(readableText(fetched));
        } catch (cause) {
          const reason = cause instanceof Error ? cause.message : String(cause);
          return failedDocument(
            previousEntry,
            url,
            reason.replace(url, 'the document'),
          );
        }

        const hash = todoHash([{ name: url, text }], settings.timezone);
        if (
          previousEntry !== undefined &&
          previousEntry.hash === hash &&
          previousEntry.error === null
        ) {
          return previousEntry;
        }
        if (apiKey === undefined || apiKey === '') {
          return failedDocument(
            previousEntry,
            url,
            `OpenRouter is not configured: set ${OPENROUTER_API_KEY_ENV}`,
          );
        }
        try {
          const raw = await complete({
            apiKey,
            timezone: settings.timezone,
            today: dateKeyIn(now, settings.timezone),
            documents: [{ name: url, text }],
            signal,
          });
          const parsed = todoCompletionSchema.parse(raw);
          return {
            url,
            hash,
            title: parsed.title,
            summary: parsed.summary,
            sections: parsed.sections,
            error: null,
          };
        } catch (cause) {
          const reason = cause instanceof Error ? cause.message : String(cause);
          return failedDocument(previousEntry, url, reason);
        }
      }),
    );

    return { documents };
  };
}

function failedDocument(
  previous: TodoDocumentEntry | undefined,
  url: string,
  error: string,
): TodoDocumentEntry {
  if (previous === undefined) {
    return { url, hash: '', title: '', summary: '', sections: [], error };
  }
  return { ...previous, error };
}

export async function fetchTextOverHttp(
  url: string,
  fetchImpl: (url: string) => Promise<Response> = fetch,
): Promise<FetchedText> {
  const target = await resolveSheetGid(url, fetchImpl);
  const response = await fetchImpl(target);
  return {
    url: response.url,
    status: response.status,
    contentType: response.headers.get('content-type'),
    body: await response.text(),
  };
}

export function defaultSheetGidFromHtml(html: string): string | null {
  const match = /items\.push\(\{[^}]*\bgid:\s*"(-?\d+)"/.exec(html);
  return match?.[1] ?? null;
}

async function resolveSheetGid(
  url: string,
  fetchImpl: (url: string) => Promise<Response>,
): Promise<string> {
  if (!URL.canParse(url)) {
    return url;
  }
  const parsed = new URL(url);
  const segments = parsed.pathname.split('/').filter((part) => part !== '');
  const isSheetHtml =
    parsed.hostname === 'docs.google.com' &&
    segments.length === 5 &&
    segments[0] === 'spreadsheets' &&
    segments[1] === 'd' &&
    segments[3] === 'htmlview' &&
    segments[4] === 'sheet';
  if (!isSheetHtml || parsed.searchParams.has('gid')) {
    return url;
  }
  const overview = await fetchImpl(
    `https://docs.google.com/spreadsheets/d/${segments[2]}/htmlview`,
  );
  if (!overview.ok) {
    return url;
  }
  const gid = defaultSheetGidFromHtml(await overview.text());
  if (gid === null) {
    return url;
  }
  parsed.searchParams.set('gid', gid);
  return parsed.toString();
}

export async function completeTodoOverOpenRouter(
  input: TodoCompletionInput,
): Promise<unknown> {
  const response = await fetch(TODO_COMPLETIONS_URL, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${input.apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: TODO_MODEL,
      temperature: 0,
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'todo', strict: true, schema: todoResponseSchema },
      },
      messages: [
        { role: 'system', content: systemPrompt(input.timezone, input.today) },
        { role: 'user', content: userPrompt(input.documents) },
      ],
    }),
    signal: input.signal,
  });
  if (!response.ok) {
    throw new Error(`OpenRouter responded ${response.status}`);
  }
  const payload = (await response.json()) as {
    readonly choices?: readonly { readonly message?: { readonly content?: unknown } }[];
  };
  const content = payload.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    throw new Error('OpenRouter returned no content');
  }
  try {
    return JSON.parse(content) as unknown;
  } catch {
    throw new Error('OpenRouter returned invalid JSON');
  }
}

export function todoHash(
  documents: readonly TodoDocument[],
  timezone: string,
): string {
  const combined = documents
    .map((document) => `${document.name}\n${document.text}`)
    .join('\n\u0000\n');
  return createHash('sha256').update(`${combined}\n${timezone}`).digest('hex');
}

export function isTodoData(value: unknown): value is TodoData {
  return todoDataSchema.safeParse(value).success;
}

export function todoDocumentError(value: unknown, rawUrl: string): string | null {
  const url = normaliseTodoUrl(rawUrl)?.url;
  if (url === undefined || !isTodoData(value)) {
    return null;
  }
  return value.documents.find((document) => document.url === url)?.error ?? null;
}

export function isSharedFetch(fetched: FetchedText): boolean {
  if (fetched.status < 200 || fetched.status >= 300) {
    return false;
  }
  if (fetched.url === undefined || fetched.url === '') {
    return true;
  }
  return URL.canParse(fetched.url) && new URL(fetched.url).hostname === 'docs.google.com';
}

function readableText(fetched: FetchedText): string {
  return isHtml(fetched) ? documentHtmlToText(fetched.body) : fetched.body;
}

function isHtml(fetched: FetchedText): boolean {
  return (fetched.contentType ?? '').toLowerCase().includes('text/html');
}

function cutToLimit(text: string): string {
  return text.length > TODO_TEXT_LIMIT ? text.slice(0, TODO_TEXT_LIMIT) : text;
}

function systemPrompt(timezone: string, today: string): string {
  return [
    "You turn a household's Google Doc or Sheet (any shape) into a short to-do list for an e-ink display.",
    'Pull out what needs to be done and what is worth seeing, visiting, watching or trying.',
    "Write each item as a short action of 60 characters or fewer ('Fix bathroom fan', 'Watch The Shining').",
    'Group items into a few sections. Put the most urgent or highest-priority items first in each section.',
    'Keep done items but mark them done.',
    "Drop summaries, counts, headings with no actions, and jokes that aren't real tasks. Don't invent tasks.",
    'At most 8 items per section and 30 overall.',
    `Write one summary sentence of 120 characters or fewer saying what matters most right now.`,
    `Give the document a short title of 40 characters or fewer naming the list itself.`,
    `Text wrapped in ~~ like ~~this~~ was struck through in the document: an item struck through there is done.`,
    `A tick, “x”, “yes” or “done” also means the item is done. A person’s name or initials become who.`,
    `Turn relative or loose dates into an ISO YYYY-MM-DD date using today, ${today}, in ${timezone}.`,
    'Give each section a clean title with no emoji, and give each item a short group or priority label as tag.',
    'Keep detail to one short note. Never invent anything that is not in the document.',
  ].join(' ');
}

function userPrompt(documents: readonly TodoDocument[]): string {
  return documents
    .map((document) => `## ${document.name}\n${document.text}`)
    .join('\n\n');
}

const todoResponseSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'summary', 'sections'],
  properties: {
    title: { type: 'string' },
    summary: { type: 'string' },
    sections: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'items'],
        properties: {
          name: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['text', 'detail', 'tag', 'who', 'due', 'done'],
              properties: {
                text: { type: 'string' },
                detail: { type: ['string', 'null'] },
                tag: { type: ['string', 'null'] },
                who: { type: ['string', 'null'] },
                due: { type: ['string', 'null'] },
                done: { type: 'boolean' },
              },
            },
          },
        },
      },
    },
  },
} as const;

export const todoSource: SourceDefinition = {
  id: TODO_SOURCE_ID,
  intervalMs: TODO_INTERVAL_MS,
  credentials: [OPENROUTER_API_KEY_ENV],
  schema: todoDataSchema,
};
