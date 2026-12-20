import { readFileSync } from 'node:fs';

import { afterEach, describe, expect, it } from 'vitest';

import { addTodoFromForm, removeTodo } from '../src/dashboard/todo';
import {
  addTodoLink,
  listTodoLinks,
  listTodoLinkViews,
  normaliseTodoUrl,
  TODO_SHARE_ERROR,
  type TodoData,
} from '../src/todo';
import {
  createTodoFetcher,
  todoSource,
  type FetchText,
  type FetchedText,
} from '../src/todo/source';
import { createApiHarness, type ApiHarness } from './api-harness';

const sheetCsv = readFileSync(
  new URL('./fixtures/todo/sheet.csv', import.meta.url),
  'utf8',
);
const docText = readFileSync(
  new URL('./fixtures/todo/doc.txt', import.meta.url),
  'utf8',
);

const SHEET_LINK =
  'https://docs.google.com/spreadsheets/d/SHEETID/edit?gid=0#gid=0';
const SHEET_URL =
  'https://docs.google.com/spreadsheets/d/SHEETID/export?format=csv&gid=0';
const DOC_LINK = 'https://docs.google.com/document/d/DOCID/edit';
const DOC_URL =
  'https://docs.google.com/document/d/DOCID/export?format=txt';

const RESULT: TodoData = {
  hash: '',
  summary: 'Fix the bathroom fan first.',
  sections: [
    {
      name: 'Home Tasks',
      items: [
        {
          text: 'Fix bathroom fan',
          detail: 'Ventilation issue',
          tag: 'High',
          who: null,
          due: null,
          done: false,
        },
      ],
    },
  ],
};

function text(body: string, contentType = 'text/csv'): FetchedText {
  return { status: 200, contentType, body };
}

function fetchMap(map: Record<string, FetchedText>): FetchText {
  return async (url) =>
    map[url] ?? { status: 404, contentType: 'text/html', body: 'missing' };
}

const open: ApiHarness[] = [];
afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

async function harness(): Promise<ApiHarness> {
  const api = await createApiHarness({
    now: '2026-01-15T07:00:00Z',
    sources: [todoSource],
  });
  open.push(api);
  await api.settings.write({ timezone: 'Europe/London' });
  return api;
}

function todoFetcher(api: ApiHarness, fetchText: FetchText) {
  return createTodoFetcher({
    apiKey: 'test-key',
    loadLinks: () => listTodoLinks(api.deps.db),
    fetchText,
    complete: async () => ({ summary: RESULT.summary, sections: RESULT.sections }),
  });
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    data.set(key, value);
  }
  return data;
}

describe('normalising a to-do link', () => {
  it('turns a sheet edit link into a CSV export, keeping the gid from the fragment', () => {
    expect(normaliseTodoUrl(SHEET_LINK)).toEqual({
      url: SHEET_URL,
      kind: 'sheet',
    });
    expect(
      normaliseTodoUrl('https://docs.google.com/spreadsheets/d/ABC/edit#gid=42'),
    ).toEqual({
      url: 'https://docs.google.com/spreadsheets/d/ABC/export?format=csv&gid=42',
      kind: 'sheet',
    });
    expect(
      normaliseTodoUrl('https://docs.google.com/spreadsheets/d/ABC/edit'),
    ).toEqual({
      url: 'https://docs.google.com/spreadsheets/d/ABC/export?format=csv&gid=0',
      kind: 'sheet',
    });
  });

  it('turns a published sheet into the same URL with output=csv', () => {
    expect(
      normaliseTodoUrl('https://docs.google.com/spreadsheets/d/e/PUB/pub?gid=7'),
    ).toEqual({
      url: 'https://docs.google.com/spreadsheets/d/e/PUB/pub?gid=7&output=csv',
      kind: 'sheet',
    });
  });

  it('turns a doc edit link into a text export and a published doc into output=txt', () => {
    expect(normaliseTodoUrl(DOC_LINK)).toEqual({ url: DOC_URL, kind: 'doc' });
    expect(
      normaliseTodoUrl('https://docs.google.com/document/d/e/PUB2/pub'),
    ).toEqual({
      url: 'https://docs.google.com/document/d/e/PUB2/pub?output=txt',
      kind: 'doc',
    });
  });

  it('rejects a link that is not a Google Doc or Sheet', () => {
    expect(normaliseTodoUrl('https://example.com/notes')).toBeNull();
    expect(normaliseTodoUrl('https://docs.google.com/presentation/d/X/edit')).toBeNull();
    expect(normaliseTodoUrl('my list')).toBeNull();
  });
});

describe('to-do links on Settings', () => {
  it('reports the share error when Google will not share the file', async () => {
    const api = await harness();
    const fetchText = fetchMap({
      [SHEET_URL]: {
        status: 401,
        contentType: 'text/html',
        body: '<html>Sign in</html>',
      },
    });

    const result = await addTodoLink(
      api.deps.db,
      { url: SHEET_LINK },
      fetchText,
      api.clock.now(),
    );

    expect(result).toEqual({ ok: false, message: TODO_SHARE_ERROR });
    expect(await listTodoLinks(api.deps.db)).toHaveLength(0);
  });

  it('saves a sheet link and refreshes the source straight away', async () => {
    const api = await harness();
    const fetchText = fetchMap({ [SHEET_URL]: text(sheetCsv) });
    api.fetchers.set('todo', todoFetcher(api, fetchText));

    const result = await addTodoFromForm(
      api.deps,
      form({ url: ` ${SHEET_LINK} `, name: 'House' }),
      fetchText,
    );

    expect(result.ok).toBe(true);
    expect(await listTodoLinks(api.deps.db)).toMatchObject([
      { name: 'House', url: SHEET_URL, kind: 'sheet' },
    ]);
    const [status] = await api.sourceStatuses();
    expect(status?.lastError).toBeNull();
    expect((status?.sample as TodoData).summary).toBe(RESULT.summary);
  });

  it('saves a doc link with the doc kind and defaults the name', async () => {
    const api = await harness();
    const fetchText = fetchMap({ [DOC_URL]: text(docText, 'text/plain') });
    api.fetchers.set('todo', todoFetcher(api, fetchText));

    const result = await addTodoFromForm(
      api.deps,
      form({ url: DOC_LINK }),
      fetchText,
    );

    expect(result.ok).toBe(true);
    expect(await listTodoLinks(api.deps.db)).toMatchObject([
      { name: 'House list', url: DOC_URL, kind: 'doc' },
    ]);
  });

  it('rejects an empty file and a duplicate', async () => {
    const api = await harness();
    const fetchText = fetchMap({ [SHEET_URL]: text('') });
    api.fetchers.set('todo', todoFetcher(api, fetchText));

    const empty = await addTodoLink(
      api.deps.db,
      { url: SHEET_LINK },
      fetchText,
      api.clock.now(),
    );
    expect(empty.ok).toBe(false);

    const good = fetchMap({ [SHEET_URL]: text(sheetCsv) });
    await addTodoLink(api.deps.db, { url: SHEET_LINK }, good, api.clock.now());
    const duplicate = await addTodoLink(
      api.deps.db,
      { url: SHEET_LINK },
      good,
      api.clock.now(),
    );
    expect(duplicate).toEqual({ ok: false, message: 'That link is already added.' });
  });

  it('removes a link and refreshes the source', async () => {
    const api = await harness();
    const fetchText = fetchMap({ [SHEET_URL]: text(sheetCsv) });
    api.fetchers.set('todo', todoFetcher(api, fetchText));
    await addTodoFromForm(api.deps, form({ url: SHEET_LINK }), fetchText);
    const [link] = await listTodoLinks(api.deps.db);

    await removeTodo(api.deps, link?.id ?? '');

    expect(await listTodoLinks(api.deps.db)).toHaveLength(0);
  });

  it('never shows the secret part of a link', async () => {
    const api = await harness();
    const fetchText = fetchMap({ [SHEET_URL]: text(sheetCsv) });
    await addTodoLink(api.deps.db, { url: SHEET_LINK }, fetchText, api.clock.now());

    const [view] = await listTodoLinkViews(api.deps.db);

    expect(view.name).toBe('House list');
    expect(view.maskedUrl).not.toContain('SHEETID');
    expect(JSON.stringify(view)).not.toContain(SHEET_URL);
  });
});
