import { afterEach, describe, expect, it } from 'vitest';

import { createInMemoryDb, closeDb, type Db } from '../src/db/client';
import { migrateDb } from '../src/db/migrate';
import { createLayout } from '../src/layouts';
import type { StoredWidgetInstance } from '../src/layouts/types';
import {
  buildTodoUnits,
  render,
  todoWidget,
  type Layout,
  type WidgetData,
} from '../src/rendering';
import {
  TODO_PASTE_MESSAGE,
  TODO_READING_MESSAGE,
} from '../src/rendering/widgets/todo';
import { parseWidgetSettings } from '../src/rendering/widget-settings';
import { DEFAULT_SETTINGS } from '../src/settings/settings';
import {
  createTodoFetcher,
  normaliseTodoUrl,
  TODO_SHARE_ERROR,
  todoDocumentError,
  type CompleteTodo,
  type TodoData,
  type TodoItem,
} from '../src/todo';
import { documentHtmlToText } from '../src/todo/html';
import {
  defaultSheetGidFromHtml,
  fetchTextOverHttp,
  isSharedFetch,
} from '../src/todo/source';
import { listTodoUrls } from '../src/todo/urls';

const DOC_EDIT_LINK = 'https://docs.google.com/document/d/DOCID/edit';
const DOC_URL = 'https://docs.google.com/document/d/DOCID/export?format=html';
const MISSING_EDIT_LINK = 'https://docs.google.com/document/d/MISSING/edit';
const SHEET_LINK = 'https://docs.google.com/spreadsheets/d/SHEETID/edit?gid=0#gid=0';
const SHEET_URL =
  'https://docs.google.com/spreadsheets/d/SHEETID/htmlview/sheet?headers=false&gid=0';
const SHEET_NO_GID_LINK =
  'https://docs.google.com/spreadsheets/d/SHEETID/edit?usp=drivesdk';
const SHEET_NO_GID_URL =
  'https://docs.google.com/spreadsheets/d/SHEETID/htmlview/sheet?headers=false';

const settings = { ...DEFAULT_SETTINGS, timezone: 'Europe/London' };
const now = new Date('2026-01-15T07:00:00Z');

const fan: TodoItem = {
  text: 'Fix bathroom fan',
  detail: null,
  tag: null,
  who: null,
  due: null,
  done: false,
};

const milk: TodoItem = {
  text: 'Buy milk',
  detail: null,
  tag: null,
  who: null,
  due: null,
  done: true,
};

const openDbs: Db[] = [];

afterEach(async () => {
  while (openDbs.length > 0) {
    await closeDb(openDbs.pop()!);
  }
});

function todoInstance(id: string, url: string): StoredWidgetInstance {
  return {
    id,
    type: 'todo',
    box: { x: 0, y: 0, w: 400, h: 320 },
    settings: { url },
  };
}

describe('normalising a to-do link', () => {
  it('turns a Doc share link and a Sheet share link into export urls', () => {
    expect(normaliseTodoUrl(DOC_EDIT_LINK)).toEqual({ url: DOC_URL, kind: 'doc' });
    expect(normaliseTodoUrl(SHEET_LINK)).toEqual({
      url: SHEET_URL,
      kind: 'sheet',
    });
  });

  it('leaves gid off a sheet link that does not name a tab', () => {
    expect(normaliseTodoUrl(SHEET_NO_GID_LINK)).toEqual({
      url: SHEET_NO_GID_URL,
      kind: 'sheet',
    });
  });

  it('reads published Docs and Sheets as HTML so formatting survives', () => {
    expect(normaliseTodoUrl('https://docs.google.com/document/d/e/2PACX-doc/pub')).toEqual({
      url: 'https://docs.google.com/document/d/e/2PACX-doc/pub',
      kind: 'doc',
    });
    expect(
      normaliseTodoUrl('https://docs.google.com/spreadsheets/d/e/2PACX-sheet/pubhtml?gid=7'),
    ).toEqual({
      url: 'https://docs.google.com/spreadsheets/d/e/2PACX-sheet/pubhtml?gid=7&single=true',
      kind: 'sheet',
    });
  });

  it('rejects anything that is not a Google Doc or Sheet link', () => {
    expect(normaliseTodoUrl('https://example.com/notes')).toBeNull();
    expect(
      normaliseTodoUrl('https://docs.google.com/presentation/d/X/edit'),
    ).toBeNull();
    expect(normaliseTodoUrl('my list')).toBeNull();
    expect(normaliseTodoUrl('')).toBeNull();
  });
});

describe('reading struck-through text from a document', () => {
  it('wraps text a Google Doc styles as line-through in ~~', () => {
    const html =
      '<html><head><style>.c3{font-weight:700;text-decoration:line-through}.c1{color:#000}</style></head>' +
      '<body><p class="c1"><span class="c3">Fix fan</span><span class="c1"> &amp; vent</span></p>' +
      '<ul><li><span class="c1">Buy milk</span></li>' +
      '<li><span style="text-decoration: line-through">Call&nbsp;Amanda</span></li></ul></body></html>';

    expect(documentHtmlToText(html)).toBe('~~Fix fan~~ & vent\nBuy milk\n~~Call Amanda~~');
  });

  it('keeps each sheet row on one line and marks struck cells', () => {
    const html =
      '<style>.ritz .waffle .s2{color:#000}.ritz .waffle .s5{text-decoration:line-through;color:#000}</style>' +
      '<table class="waffle"><tbody>' +
      '<tr><th class="row-headers">1</th><td class="s2 softmerge"><div class="softmerge-inner">Must Watch</div></td><td></td><td class="s5">The Shining</td></tr>' +
      '<tr><td class="s2">Home</td><td class="s2">Paint fence</td></tr>' +
      '</tbody></table>';

    expect(documentHtmlToText(html)).toBe('Must Watch | ~~The Shining~~\nHome | Paint fence');
  });

  it('ignores scripts, styles and comments', () => {
    expect(
      documentHtmlToText('<script>var a = "<p>no</p>";</script><!-- <p>no</p> --><p>yes &#x2713; &#8212;</p>'),
    ).toBe('yes ✓ —');
  });
});

describe('telling a shared document from a sign-in page', () => {
  it('rejects a redirect to Google sign-in and accepts the document itself', () => {
    expect(
      isSharedFetch({ url: DOC_URL, status: 200, contentType: 'text/html', body: '<p>list</p>' }),
    ).toBe(true);
    expect(
      isSharedFetch({
        url: 'https://accounts.google.com/v3/signin/identifier?continue=x',
        status: 200,
        contentType: 'text/html',
        body: '<p>Sign in</p>',
      }),
    ).toBe(false);
    expect(isSharedFetch({ url: DOC_URL, status: 401, contentType: 'text/html', body: '' })).toBe(false);
  });
});

describe('fetching the default tab of a shared Sheet', () => {
  const OVERVIEW_URL = 'https://docs.google.com/spreadsheets/d/SHEETID/htmlview';
  const DEFAULT_GID_URL = `${SHEET_NO_GID_URL}&gid=1541365500`;
  const overviewHtml =
    '<script>var items = [];items.push({name: "100 Greatest Films", pageUrl: "https:\\/\\/docs.google.com\\/spreadsheets\\/d\\/SHEETID\\/htmlview\\/sheet?headers\\x3dtrue&gid=1541365500", gid: "1541365500",initialSheet: (false)});</script>';

  it('finds the default tab gid in the htmlview page', () => {
    expect(defaultSheetGidFromHtml(overviewHtml)).toBe('1541365500');
    expect(defaultSheetGidFromHtml('<html></html>')).toBeNull();
  });

  it('looks up the default tab gid before fetching the sheet html', async () => {
    const calls: string[] = [];
    const fetched = await fetchTextOverHttp(SHEET_NO_GID_URL, async (url) => {
      calls.push(url);
      if (url === OVERVIEW_URL) {
        return new Response(overviewHtml, {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      if (url === DEFAULT_GID_URL) {
        return new Response('<table><tr><td>Parasite</td></tr></table>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
      return new Response('Page Not Found', {
        status: 400,
        headers: { 'content-type': 'text/html' },
      });
    });

    expect(calls).toEqual([OVERVIEW_URL, DEFAULT_GID_URL]);
    expect(fetched.status).toBe(200);
    expect(fetched.body).toContain('Parasite');
  });

  it('fetches a link that already names its tab directly', async () => {
    const calls: string[] = [];
    const fetched = await fetchTextOverHttp(SHEET_URL, async (url) => {
      calls.push(url);
      return new Response('<table><tr><td>Parasite</td></tr></table>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    });

    expect(calls).toEqual([SHEET_URL]);
    expect(fetched.status).toBe(200);
  });
});

describe('the todo widget settings', () => {
  it('accepts a Doc or Sheet link and rejects other urls', () => {
    expect(parseWidgetSettings('todo', { url: DOC_EDIT_LINK })).toEqual({
      ok: true,
      settings: { url: DOC_EDIT_LINK },
    });
    expect(parseWidgetSettings('todo', { url: SHEET_LINK }).ok).toBe(true);
    expect(parseWidgetSettings('todo', {})).toEqual({
      ok: true,
      settings: undefined,
    });
    expect(parseWidgetSettings('todo', { url: 'https://example.com' }).ok).toBe(
      false,
    );
    expect(parseWidgetSettings('todo', { section: 'home' }).ok).toBe(false);
  });

  it('explains how to get a valid link', () => {
    expect(parseWidgetSettings('todo', { url: 'https://example.com' })).toEqual({
      ok: false,
      message:
        "url: That isn't a Google Doc or Sheet link. Paste the link from the browser's address bar or from Share → Copy link.",
      field: 'url',
      reason:
        "That isn't a Google Doc or Sheet link. Paste the link from the browser's address bar or from Share → Copy link.",
    });
  });
});

describe('reporting a document that could not be read', () => {
  const entry = {
    url: DOC_URL,
    hash: 'h',
    title: 'House',
    summary: '',
    sections: [],
    error: TODO_SHARE_ERROR,
  };

  it('finds the error for a pasted link by its normalised url', () => {
    expect(todoDocumentError({ documents: [entry] }, DOC_EDIT_LINK)).toBe(TODO_SHARE_ERROR);
  });

  it('reports nothing for a readable document, another link or no data', () => {
    expect(todoDocumentError({ documents: [{ ...entry, error: null }] }, DOC_EDIT_LINK)).toBeNull();
    expect(todoDocumentError({ documents: [entry] }, SHEET_LINK)).toBeNull();
    expect(todoDocumentError(undefined, DOC_EDIT_LINK)).toBeNull();
    expect(todoDocumentError({ documents: [entry] }, 'https://example.com')).toBeNull();
  });
});

describe('collecting to-do urls from layouts', () => {
  it('reads every todo widget and drops duplicates', async () => {
    const db = createInMemoryDb();
    openDbs.push(db);
    await migrateDb(db);

    await createLayout(
      db,
      {
        name: 'Home',
        widgets: [
          todoInstance('a', DOC_EDIT_LINK),
          todoInstance('b', SHEET_LINK),
          { id: 'c', type: 'hello', box: { x: 0, y: 0, w: 400, h: 160 } },
        ],
      },
      now,
    );
    await createLayout(db, { name: 'Work', widgets: [todoInstance('d', DOC_EDIT_LINK)] }, now);

    expect(await listTodoUrls(db)).toEqual([DOC_URL, SHEET_URL]);
  });
});

describe('the to-do source', () => {
  function bodies(map: Record<string, string>) {
    return async (url: string) => ({
      status: 200,
      contentType: url === DOC_URL ? 'text/plain' : 'text/csv',
      body: map[url] ?? '',
    });
  }

  it('summarises each document and only re-runs the one that changed', async () => {
    let calls = 0;
    let docBody = 'buy milk';
    const complete: CompleteTodo = async ({ documents }) => {
      calls += 1;
      const text = documents[0]?.text ?? '';
      return { title: `Title of ${text}`, summary: `Summary of ${text}`, sections: [] };
    };
    const fetcher = createTodoFetcher({
      apiKey: 'test-key',
      loadUrls: async () => [DOC_URL, SHEET_URL],
      fetchText: async (url) => ({
        status: 200,
        contentType: url === DOC_URL ? 'text/plain' : 'text/csv',
        body: url === DOC_URL ? docBody : 'sheet body',
      }),
      complete,
    });

    const first = (await fetcher({ settings, now })) as TodoData;
    expect(calls).toBe(2);
    expect(first.documents.map((entry) => entry.url)).toEqual([DOC_URL, SHEET_URL]);

    docBody = 'buy milk and eggs';
    const second = (await fetcher({ settings, now, previous: first })) as TodoData;

    expect(calls).toBe(3);
    const doc = second.documents.find((entry) => entry.url === DOC_URL)!;
    const sheet = second.documents.find((entry) => entry.url === SHEET_URL)!;
    expect(doc.hash).not.toBe(first.documents[0]!.hash);
    expect(sheet).toBe(first.documents.find((entry) => entry.url === SHEET_URL));
    expect(doc.error).toBeNull();
  });

  it('records a failure without throwing and keeps the previous fields', async () => {
    let fail = false;
    const complete: CompleteTodo = async () => ({
      title: 'House jobs',
      summary: 'Fix the fan.',
      sections: [{ name: 'Home', items: [fan] }],
    });
    const fetcher = createTodoFetcher({
      apiKey: 'test-key',
      loadUrls: async () => [DOC_URL, SHEET_URL],
      fetchText: async (url) => {
        if (url === DOC_URL && fail) {
          throw new Error('network down');
        }
        return {
          status: 200,
          contentType: url === DOC_URL ? 'text/plain' : 'text/csv',
          body: url === DOC_URL ? 'doc body' : 'sheet body',
        };
      },
      complete,
    });

    const first = (await fetcher({ settings, now })) as TodoData;
    fail = true;
    const second = (await fetcher({ settings, now, previous: first })) as TodoData;

    const doc = second.documents.find((entry) => entry.url === DOC_URL)!;
    expect(doc.error).toContain('network down');
    expect(doc.title).toBe('House jobs');
    expect(doc.sections).toEqual(
      first.documents.find((entry) => entry.url === DOC_URL)!.sections,
    );
    expect(second.documents.find((entry) => entry.url === SHEET_URL)!.error).toBeNull();
  });

  it('flags a document Google will not share', async () => {
    const fetcher = createTodoFetcher({
      apiKey: 'test-key',
      loadUrls: async () => [DOC_URL],
      fetchText: async () => ({
        status: 401,
        contentType: 'text/html',
        body: '<html>Sign in</html>',
      }),
      complete: async () => ({ title: 't', summary: 's', sections: [] }),
    });

    const value = (await fetcher({ settings, now })) as TodoData;
    expect(value.documents[0]!.error).toBe(TODO_SHARE_ERROR);
    expect(value.documents[0]!.sections).toEqual([]);
  });

  it('records a missing key per document and never throws', async () => {
    const fetcher = createTodoFetcher({
      loadUrls: async () => [DOC_URL],
      fetchText: bodies({ [DOC_URL]: 'doc body' }),
      complete: async () => ({ title: 't', summary: 's', sections: [] }),
    });

    const value = (await fetcher({ settings, now })) as TodoData;
    expect(value.documents[0]!.error).toContain('OPENROUTER_API_KEY');
  });

  it('sends struck-through items to the model marked with ~~', async () => {
    const sent: string[] = [];
    const fetcher = createTodoFetcher({
      apiKey: 'test-key',
      loadUrls: async () => [DOC_URL],
      fetchText: async () => ({
        url: DOC_URL,
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: '<style>.c2{text-decoration:line-through}</style><p class="c2">Fix fan</p><p>Buy milk</p>',
      }),
      complete: async ({ documents }) => {
        sent.push(documents[0]?.text ?? '');
        return { title: 't', summary: 's', sections: [] };
      },
    });

    await fetcher({ settings, now });
    expect(sent).toEqual(['~~Fix fan~~\nBuy milk']);
  });

  it('returns no documents when no widget points at one', async () => {
    const fetcher = createTodoFetcher({
      apiKey: 'test-key',
      loadUrls: async () => [],
    });

    expect(await fetcher({ settings, now })).toEqual({ documents: [] });
  });
});

const todoData: TodoData = {
  documents: [
    {
      url: DOC_URL,
      hash: 'doc-hash',
      title: 'House jobs',
      summary: 'Fix the fan.',
      sections: [{ name: 'Home', items: [fan] }],
      error: null,
    },
    {
      url: SHEET_URL,
      hash: 'sheet-hash',
      title: 'Groceries',
      summary: 'Restock the fridge.',
      sections: [{ name: 'Shop', items: [milk] }],
      error: null,
    },
  ],
};

const failureUrl = 'https://docs.google.com/document/d/FAIL/export?format=html';

const data: WidgetData = {
  sources: { todo: todoData },
  settings: { timezone: 'Europe/London' },
};

const failureData: WidgetData = {
  sources: {
    todo: {
      documents: [
        {
          url: failureUrl,
          hash: '',
          title: '',
          summary: '',
          sections: [],
          error: TODO_SHARE_ERROR,
        },
      ],
    },
  },
  settings: { timezone: 'Europe/London' },
};

async function renderTodo(
  widgetData: WidgetData,
  size: { readonly width: number; readonly height: number },
  widgetSettings?: Readonly<Record<string, unknown>>,
): Promise<Uint8Array> {
  const layout: Layout = {
    id: 'test',
    widgets: [
      {
        id: 'todo',
        widget: todoWidget,
        type: 'todo',
        settings: widgetSettings,
        box: { x: 0, y: 0, w: size.width, h: size.height },
      },
    ],
  };
  return (await render(layout, widgetData)).gray2;
}

describe('the to-do widget', () => {
  it('renders the chosen document\u2019s title, summary and items only', async () => {
    const units = buildTodoUnits(todoData.documents[0]!, true);
    expect(units[0]).toEqual({ kind: 'header', text: 'House jobs' });
    expect(units[1]).toEqual({ kind: 'summary', text: 'Fix the fan.' });
    expect(units.some((unit) => unit.kind === 'item' && unit.item.text === 'Fix bathroom fan')).toBe(true);
    expect(units.some((unit) => unit.kind === 'item' && unit.item.text === 'Buy milk')).toBe(false);

    const doc = await renderTodo(data, { width: 800, height: 480 }, { url: DOC_EDIT_LINK });
    const sheet = await renderTodo(data, { width: 800, height: 480 }, { url: SHEET_LINK });
    expect(doc).not.toEqual(sheet);

    const otherChanged: WidgetData = {
      ...data,
      sources: {
        todo: {
          documents: [
            todoData.documents[0]!,
            {
              ...todoData.documents[1]!,
              summary: 'A different summary.',
              sections: [{ name: 'Other', items: [{ ...milk, text: 'Something else' }] }],
            },
          ],
        },
      },
    };
    const docAgain = await renderTodo(otherChanged, { width: 800, height: 480 }, {
      url: DOC_EDIT_LINK,
    });
    expect(docAgain).toEqual(doc);
  });

  it('shows a prompt to paste a link when none is set', async () => {
    const paste = await renderTodo(data, { width: 800, height: 480 });
    const ready = await renderTodo(data, { width: 800, height: 480 }, { url: DOC_EDIT_LINK });
    expect(paste).not.toEqual(ready);
    expect(TODO_PASTE_MESSAGE).toContain('Paste');
  });

  it('shows a reading state before the document has an entry', async () => {
    const reading = await renderTodo(data, { width: 800, height: 480 }, { url: MISSING_EDIT_LINK });
    const ready = await renderTodo(data, { width: 800, height: 480 }, { url: DOC_EDIT_LINK });
    expect(reading).not.toEqual(ready);
    expect(TODO_READING_MESSAGE).toContain('Reading');
  });

  it('shows the error text when a document failed and has no sections', async () => {
    const failed = await renderTodo(failureData, { width: 800, height: 480 }, {
      url: 'https://docs.google.com/document/d/FAIL/edit',
    });
    const ready = await renderTodo(data, { width: 800, height: 480 }, { url: DOC_EDIT_LINK });
    expect(failed).not.toEqual(ready);
    expect(TODO_SHARE_ERROR).toContain('Share');
  });

  it('shows the summary from 120px tall and hides it below', async () => {
    const tall = await renderTodo(data, { width: 800, height: 120 }, { url: DOC_EDIT_LINK });
    const tallNoSummary = await renderTodo(
      { ...data, sources: { todo: clearSummary(todoData) } },
      { width: 800, height: 120 },
      { url: DOC_EDIT_LINK },
    );
    const short = await renderTodo(data, { width: 800, height: 119 }, { url: DOC_EDIT_LINK });
    const shortNoSummary = await renderTodo(
      { ...data, sources: { todo: clearSummary(todoData) } },
      { width: 800, height: 119 },
      { url: DOC_EDIT_LINK },
    );

    expect(tall).not.toEqual(tallNoSummary);
    expect(short).toEqual(shortNoSummary);
  });
});

function clearSummary(value: TodoData): TodoData {
  return {
    documents: value.documents.map((entry) => ({ ...entry, summary: '' })),
  };
}
