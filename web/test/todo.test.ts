import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import {
  render,
  todoWidget,
  type Layout,
  type WidgetData,
} from '../src/rendering';
import { DEFAULT_SETTINGS } from '../src/settings/settings';
import {
  createTodoFetcher,
  type CompleteTodo,
  type FetchText,
  type TodoData,
  type TodoItem,
} from '../src/todo';

const sheetCsv = readFileSync(
  new URL('./fixtures/todo/sheet.csv', import.meta.url),
  'utf8',
);

const SHEET_URL =
  'https://docs.google.com/spreadsheets/d/SHEETID/export?format=csv&gid=0';
const settings = { ...DEFAULT_SETTINGS, timezone: 'Europe/London' };
const now = new Date('2026-01-15T07:00:00Z');

const item: TodoItem = {
  text: 'Fix bathroom fan',
  detail: 'Ventilation issue',
  tag: 'High',
  who: 'Joel',
  due: '2020-01-01',
  done: false,
};

function fetchTextFor(body: string): FetchText {
  return async () => ({ status: 200, contentType: 'text/csv', body });
}

function loadLinks() {
  return Promise.resolve([{ name: 'House', url: SHEET_URL }]);
}

describe('the to-do source', () => {
  it('returns the previous value without calling the model when the hash is unchanged', async () => {
    let calls = 0;
    const complete: CompleteTodo = async () => {
      calls += 1;
      return { summary: 'Do the fan.', sections: [] };
    };
    const fetcher = createTodoFetcher({
      apiKey: 'test-key',
      loadLinks,
      fetchText: fetchTextFor(sheetCsv),
      complete,
    });

    const first = await fetcher({ settings, now });
    const second = await fetcher({ settings, now, previous: first });

    expect(calls).toBe(1);
    expect(second).toBe(first);
  });

  it('calls the model once more when the CSV changes and validates the result', async () => {
    let calls = 0;
    let csv = sheetCsv;
    const complete: CompleteTodo = async () => {
      calls += 1;
      return {
        summary: 'Fix the bathroom fan first.',
        sections: [{ name: 'Home Tasks', items: [item] }],
      };
    };
    const fetcher = createTodoFetcher({
      apiKey: 'test-key',
      loadLinks,
      fetchText: async () => ({ status: 200, contentType: 'text/csv', body: csv }),
      complete,
    });

    const first = await fetcher({ settings, now });
    csv = `${sheetCsv}\nNew,Do the thing,,`;
    const second = (await fetcher({ settings, now, previous: first })) as TodoData;

    expect(calls).toBe(2);
    expect(second.summary).toBe('Fix the bathroom fan first.');
    expect(second.sections[0]?.items[0]?.text).toBe('Fix bathroom fan');
    expect(second.hash).not.toBe((first as TodoData).hash);
  });

  it('throws on a bad model response', async () => {
    const fetcher = createTodoFetcher({
      apiKey: 'test-key',
      loadLinks,
      fetchText: fetchTextFor(sheetCsv),
      complete: async () => ({ summary: 5 }),
    });

    await expect(fetcher({ settings, now })).rejects.toThrow();
  });

  it('throws the model error so the last good value is kept', async () => {
    const fetcher = createTodoFetcher({
      apiKey: 'test-key',
      loadLinks,
      fetchText: fetchTextFor(sheetCsv),
      complete: async () => {
        throw new Error('OpenRouter responded 500');
      },
    });

    await expect(fetcher({ settings, now })).rejects.toThrow(
      'OpenRouter responded 500',
    );
  });

  it('says how to add a link when there are none, and needs a key to call the model', async () => {
    const none = createTodoFetcher({
      apiKey: 'test-key',
      loadLinks: async () => [],
      fetchText: fetchTextFor(sheetCsv),
      complete: async () => ({ summary: '', sections: [] }),
    });
    await expect(none({ settings, now })).rejects.toThrow('add one on the Settings page');

    const noKey = createTodoFetcher({
      loadLinks,
      fetchText: fetchTextFor(sheetCsv),
      complete: async () => ({ summary: '', sections: [] }),
    });
    await expect(noKey({ settings, now })).rejects.toThrow('OPENROUTER_API_KEY');
  });
});

const todoData: TodoData = {
  hash: 'hash',
  summary: 'Fix the bathroom fan first.',
  sections: [
    {
      name: 'Home Tasks',
      items: [
        item,
        {
          text: 'Fix closet light',
          detail: null,
          tag: 'Medium',
          who: null,
          due: null,
          done: false,
        },
        {
          text: 'Renew insurance',
          detail: null,
          tag: null,
          who: null,
          due: null,
          done: true,
        },
      ],
    },
    {
      name: 'Movies',
      items: [
        {
          text: 'Watch The Shining',
          detail: null,
          tag: 'Must Watch',
          who: null,
          due: null,
          done: false,
        },
      ],
    },
  ],
};

const data: WidgetData = {
  sources: { todo: todoData },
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
  it('renders items, sections and a summary', async () => {
    const drawn = await renderTodo(data, { width: 800, height: 480 });
    expect(drawn.length).toBeGreaterThan(0);
  });

  it('shows a calm state when there is nothing or no data', async () => {
    const empty = await renderTodo(
      { sources: { todo: { ...todoData, sections: [] } }, settings: { timezone: 'UTC' } },
      { width: 800, height: 480 },
    );
    const missing = await renderTodo(
      { sources: {}, settings: { timezone: 'UTC' } },
      { width: 800, height: 480 },
    );
    const drawn = await renderTodo(data, { width: 800, height: 480 });

    expect(empty).not.toEqual(drawn);
    expect(missing).not.toEqual(drawn);
    expect(missing).not.toEqual(empty);
  });

  it('fills the height and hides what does not fit', async () => {
    const many: TodoData = {
      hash: 'hash',
      summary: '',
      sections: [
        {
          name: 'Home Tasks',
          items: Array.from({ length: 40 }, (_, index) => ({
            text: `Task number ${index}`,
            detail: null,
            tag: null,
            who: null,
            due: null,
            done: false,
          })),
        },
      ],
    };
    const tall = await renderTodo(
      { sources: { todo: many }, settings: { timezone: 'UTC' } },
      { width: 800, height: 480 },
    );
    const short = await renderTodo(
      { sources: { todo: many }, settings: { timezone: 'UTC' } },
      { width: 800, height: 120 },
    );

    expect(short).not.toEqual(tall);
  });

  it('honours a section filter and the summary height rule', async () => {
    const filtered = await renderTodo(
      data,
      { width: 800, height: 480 },
      { section: 'movies' },
    );
    const all = await renderTodo(data, { width: 800, height: 480 });
    const tallNoSummary = await renderTodo(
      { ...data, sources: { todo: { ...todoData, summary: '' } } },
      { width: 800, height: 480 },
    );
    const shortWithSummary = await renderTodo(data, { width: 800, height: 180 });
    const shortNoSummary = await renderTodo(
      { ...data, sources: { todo: { ...todoData, summary: '' } } },
      { width: 800, height: 180 },
    );

    expect(filtered).not.toEqual(all);
    expect(tallNoSummary).not.toEqual(all);
    expect(shortWithSummary).toEqual(shortNoSummary);
  });
});
