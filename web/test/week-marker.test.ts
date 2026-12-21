import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'vitest';

import { readWeekLeft, weekLeftPercent, type Gauge } from '../src/gauges';
import { openRouterModelsWidget, render, widgetFor, type Layout, type WidgetData } from '../src/rendering';
import { gaugesLayout } from '../src/rendering/layouts/gauges';
import { DEFAULT_SETTINGS } from '../src/settings/settings';
import { GROKBOT_SOURCE_ID } from '../src/sources/grokbot';
import {
  createOpenRouterActivityFetcher,
  OPENROUTER_ACTIVITY_SOURCE_ID,
} from '../src/sources/openrouter-activity';
import { expectGoldenFrame } from './golden-frame';

const NOW = new Date('2026-12-18T12:00:00.000Z');
const RESET = new Date('2026-12-21T00:00:00.000Z');

function weekly(remaining: number, resetsAt = RESET): Gauge {
  return {
    id: 'anthropic.week',
    provider: 'anthropic',
    window: 'week',
    label: 'Weekly',
    kind: 'allowance',
    capacity: 100,
    remaining,
    resetsAt,
    at: NOW,
  };
}

const fiveHour: Gauge = {
  ...weekly(41, new Date('2026-12-18T15:00:00.000Z')),
  id: 'anthropic.5h',
  window: '5h',
  label: '5-hour',
};

const balance: Gauge = {
  ...weekly(31.25),
  id: 'openrouter.balance',
  provider: 'openrouter',
  window: 'balance',
  label: 'Balance',
  kind: 'balance',
  capacity: 50,
};

const grokBot = {
  snapshotDate: '2026-12-18',
  capturedAt: null,
  weeklyPctUsed: 72,
  grokBotPctOfLimit: null,
  creditsUsd: null,
  resetsAt: '2026-12-22T09:00:00.000Z',
  resetLabel: null,
  bots: [],
};

async function usageData(gauges: readonly Gauge[]): Promise<WidgetData> {
  const activity = await createOpenRouterActivityFetcher({
    managementKey: 'mk-test',
    fetchImpl: async () =>
      new Response(
        await readFile(new URL('./fixtures/openrouter-activity.json', import.meta.url), 'utf8'),
        { headers: { 'content-type': 'application/json' } },
      ),
  })({ now: NOW, settings: DEFAULT_SETTINGS });
  const sources = {
    'openrouter-spend': { today: 5.2, week: 31.47, month: 142.1, keys: 3 },
    grok: { balance: 18.5, today: 0.6, week: 3.1, month: 9.4, trackedSince: null },
    [GROKBOT_SOURCE_ID]: grokBot,
    [OPENROUTER_ACTIVITY_SOURCE_ID]: activity,
  };
  return {
    gauges,
    sources,
    settings: { ...DEFAULT_SETTINGS, timezone: 'UTC' },
    weekLeft: readWeekLeft(gauges, sources, NOW),
  };
}

function usageLayout(boxes: Layout['widgets'][number]['box'][], withModels = false): Layout {
  const widget = widgetFor('ai-usage')!;
  return {
    id: 'usage',
    widgets: [
      ...boxes.map((box, index) => ({ id: `usage-${index}`, type: 'ai-usage', widget, box })),
      ...(withModels
        ? [
            {
              id: 'models',
              type: 'openrouter-models',
              widget: openRouterModelsWidget,
              box: { x: 400, y: 0, w: 400, h: 480 },
            },
          ]
        : []),
    ],
  };
}

describe('how much of the week is left', () => {
  it('counts down to the reset in whole percent', () => {
    expect(weekLeftPercent(RESET, new Date('2026-12-14T00:00:00.000Z'))).toBe(100);
    expect(weekLeftPercent(RESET, new Date('2026-12-17T12:00:00.000Z'))).toBe(50);
    expect(weekLeftPercent(RESET, NOW)).toBe(36);
  });

  it('says nothing once the reset has passed, as the reading is stale', () => {
    expect(weekLeftPercent(RESET, RESET)).toBeNull();
    expect(readWeekLeft([weekly(62)], {}, new Date('2026-12-21T01:00:00.000Z'))).toEqual({});
  });

  it('holds still between polls, so a passing minute does not redraw the display', () => {
    const minuteLater = new Date(NOW.getTime() + 60_000);
    expect(readWeekLeft([weekly(62)], {}, minuteLater)).toEqual(readWeekLeft([weekly(62)], {}, NOW));
  });

  it('covers weekly allowances and the Grok week, not balances or shorter windows', () => {
    expect(
      readWeekLeft([weekly(62), fiveHour, balance], { [GROKBOT_SOURCE_ID]: grokBot }, NOW),
    ).toEqual({ 'anthropic.week': 36, grokbot: 55 });
  });

  it('ignores a Grok reset it cannot read', () => {
    expect(readWeekLeft([], { [GROKBOT_SOURCE_ID]: { ...grokBot, resetsAt: 'soon' } }, NOW)).toEqual({});
  });
});

describe('the week marker golden frames', () => {
  it('marks the week on each weekly bar at full size', async () => {
    const data = await usageData([weekly(62), fiveHour, balance]);
    const frame = await render(usageLayout([{ x: 0, y: 0, w: 800, h: 480 }]), data);
    await expectGoldenFrame('ai-usage-full', frame);
  });

  it('marks it at half width beside the models', async () => {
    const data = await usageData([weekly(62), fiveHour, balance]);
    const frame = await render(usageLayout([{ x: 0, y: 0, w: 400, h: 480 }], true), data);
    await expectGoldenFrame('ai-usage-half', frame);
  });

  it('fits the smaller sizes', async () => {
    const data = await usageData([weekly(20), fiveHour, balance]);
    const frame = await render(
      usageLayout([
        { x: 0, y: 0, w: 600, h: 320 },
        { x: 600, y: 0, w: 200, h: 320 },
        { x: 0, y: 320, w: 400, h: 160 },
        { x: 400, y: 320, w: 200, h: 160 },
      ]),
      data,
    );
    await expectGoldenFrame('ai-usage-small', frame);
  });

  it('marks the week on the gauge widget', async () => {
    const frame = await render(gaugesLayout, await usageData([weekly(20), fiveHour]));
    await expectGoldenFrame('gauge-week-marker', frame);
  });

  it('fits the smaller gauges', async () => {
    const widget = widgetFor('gauge')!;
    const boxes = [
      { x: 0, y: 0, w: 400, h: 320 },
      { x: 400, y: 0, w: 200, h: 320 },
      { x: 600, y: 0, w: 200, h: 160 },
      { x: 0, y: 320, w: 400, h: 160 },
      { x: 400, y: 320, w: 400, h: 160 },
    ];
    const frame = await render(
      { id: 'small', widgets: boxes.map((box, index) => ({ id: `gauge-${index}`, widget, box })) },
      await usageData([weekly(62), fiveHour]),
    );
    await expectGoldenFrame('gauge-week-marker-small', frame);
  });
});
