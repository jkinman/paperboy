import { readFile } from 'node:fs/promises';

import { describe, it } from 'vitest';

import { readWeekLeft, type Gauge } from '../src/gauges';
import { render, widgetFor, type Layout, type WidgetBox, type WidgetData } from '../src/rendering';
import { DEFAULT_SETTINGS } from '../src/settings/settings';
import { GROKBOT_SOURCE_ID } from '../src/sources/grokbot';
import { createWeatherFetcher } from '../src/sources/weather';
import type { TodoData, TodoItem } from '../src/todo';
import { busyAgenda } from './calendar-fixtures';
import { expectGoldenFrame } from './golden-frame';

const NOW = new Date('2026-01-15T07:00:00Z');
const LONDON = { name: 'London', latitude: 51.5072, longitude: -0.1276 };
const SETTINGS = { ...DEFAULT_SETTINGS, timezone: 'Europe/London', weatherLocation: LONDON };
const DOC_LINK = 'https://docs.google.com/document/d/SHOWCASE/edit';
const DOC_URL = 'https://docs.google.com/document/d/SHOWCASE/export?format=html';

function gauge(id: string, window: string, remaining: number, resetsAt: string): Gauge {
  return {
    id,
    provider: id.split('.')[0]!,
    window,
    label: window === 'week' ? 'Weekly' : '5-hour',
    kind: 'allowance',
    capacity: 100,
    remaining,
    resetsAt: new Date(resetsAt),
    at: NOW,
  };
}

function item(text: string, extra: Partial<TodoItem> = {}): TodoItem {
  return { text, detail: null, tag: null, who: null, due: null, done: false, ...extra };
}

const todo: TodoData = {
  documents: [
    {
      url: DOC_URL,
      hash: 'showcase',
      title: 'Launch plan',
      summary: 'Ship the housing and the firmware beta by the end of the month.',
      sections: [
        {
          name: 'Hardware',
          items: [
            item('Print the test coupon', { tag: 'CAD', who: 'Sam' }),
            item('Measure the board and ribbon', { who: 'Alex' }),
            item('Order the batteries', { done: true }),
          ],
        },
        {
          name: 'Firmware',
          items: [
            item('Deep sleep between polls', { tag: 'Power' }),
            item('Wi-Fi setup screen', { who: 'Sam' }),
            item('Battery level on the badge', { done: true }),
          ],
        },
      ],
      error: null,
    },
  ],
};

async function showcaseData(): Promise<WidgetData> {
  const recorded = await readFile(new URL('./fixtures/open-meteo-rainy.json', import.meta.url), 'utf8');
  const weather = await createWeatherFetcher(
    async () => new Response(recorded, { headers: { 'content-type': 'application/json' } }),
  )({ now: new Date('2026-01-01T00:00:00Z'), settings: SETTINGS });
  const gauges = [
    gauge('anthropic.week', 'week', 58, '2026-01-19T00:00:00Z'),
    gauge('anthropic.5h', '5h', 74, '2026-01-15T10:00:00Z'),
  ];
  const sources = {
    calendar: busyAgenda,
    weather,
    todo,
    'openrouter-spend': { today: 3.1, week: 18.4, month: 64.9, keys: 2 },
    grok: { balance: 22.5, today: 0.4, week: 2.2, month: 7.8, trackedSince: null },
    [GROKBOT_SOURCE_ID]: {
      snapshotDate: '2026-01-15',
      capturedAt: null,
      weeklyPctUsed: 61,
      grokBotPctOfLimit: null,
      creditsUsd: null,
      resetsAt: '2026-01-20T17:00:00Z',
      resetLabel: null,
      bots: [],
    },
  };
  return { sources, settings: SETTINGS, gauges, weekLeft: readWeekLeft(gauges, sources, NOW) };
}

function layout(widgets: readonly [string, WidgetBox, Record<string, unknown>?][]): Layout {
  return {
    id: 'showcase',
    widgets: widgets.map(([type, box, settings], index) => ({
      id: `${type}-${index}`,
      type,
      widget: widgetFor(type)!,
      box,
      settings,
    })),
  };
}

describe('the README showcase frames', () => {
  it('renders a desk layout of the calendar, AI usage and weather', async () => {
    const frame = await render(
      layout([
        ['calendar', { x: 0, y: 0, w: 400, h: 480 }],
        ['ai-usage', { x: 400, y: 0, w: 400, h: 320 }],
        ['weather', { x: 400, y: 320, w: 400, h: 160 }],
      ]),
      await showcaseData(),
    );
    await expectGoldenFrame('showcase-desk', frame);
  });

  it('renders a document summary', async () => {
    const frame = await render(
      layout([['todo', { x: 0, y: 0, w: 800, h: 480 }, { url: DOC_LINK }]]),
      await showcaseData(),
    );
    await expectGoldenFrame('showcase-document', frame);
  });
});
