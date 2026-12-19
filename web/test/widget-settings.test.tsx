/**
 * Per-widget settings: typed schemas for every registered widget, and the gauge
 * widgets honouring their selected source.
 */

import { describe, expect, it } from 'vitest';

import type { Gauge, Reading } from '../src/gauges';
import {
  WIDGETS,
  render,
  widgetFor,
  type Layout,
  type WidgetData,
} from '../src/rendering';
import {
  DEFAULT_WEATHER_SETTINGS,
  WIDGET_SETTINGS_SCHEMAS,
  parseWidgetSettings,
  readWeatherSettings,
} from '../src/rendering/widget-settings';

const AT = new Date('2026-12-18T12:00:00.000Z');

const gauges: Gauge[] = [
  {
    id: 'openrouter.balance',
    provider: 'openrouter',
    window: 'balance',
    label: 'Balance',
    kind: 'balance',
    capacity: 77.01,
    remaining: 76.85,
    resetsAt: null,
    burnRate: 0.1,
    projection: new Date('2026-12-20T23:45:00.000Z'),
    warning: false,
    at: AT,
  },
  {
    id: 'anthropic.week',
    provider: 'anthropic',
    window: 'week',
    label: 'Weekly',
    kind: 'allowance',
    capacity: 100,
    remaining: 62,
    resetsAt: new Date('2026-12-21T00:00:00.000Z'),
    burnRate: 0.5,
    projection: new Date('2026-12-23T16:00:00.000Z'),
    warning: false,
    at: AT,
  },
];

const readings: Reading[] = [
  {
    kind: 'balance',
    provider: 'openrouter',
    window: 'balance',
    label: 'Balance',
    at: AT,
    balance: 76.85,
    topUp: 77.01,
    resetsAt: null,
  },
  {
    kind: 'allowance',
    provider: 'anthropic',
    window: 'week',
    label: 'Weekly',
    at: AT,
    limit: 100,
    used: 38,
    resetsAt: new Date('2026-12-21T00:00:00.000Z'),
  },
];

const data: WidgetData = {
  gauges,
  gaugeReadings: readings,
  settings: { timezone: 'UTC' },
};

describe('per-widget settings schemas', () => {
  it('has an explicit schema for every registered widget type', () => {
    expect(Object.keys(WIDGET_SETTINGS_SCHEMAS).sort()).toEqual(
      Object.keys(WIDGETS).sort(),
    );
  });

  it('accepts a valid gauge source and normalizes empty settings away', () => {
    expect(parseWidgetSettings('gauge', { provider: 'openrouter' })).toEqual({
      ok: true,
      settings: { provider: 'openrouter' },
    });
    expect(parseWidgetSettings('gauge', {})).toEqual({
      ok: true,
      settings: undefined,
    });
    expect(parseWidgetSettings('gauge', undefined)).toEqual({
      ok: true,
      settings: undefined,
    });
  });

  it('rejects an unknown provider or key instead of storing arbitrary JSON', () => {
    const badProvider = parseWidgetSettings('gauge', { provider: 'clog' });
    expect(badProvider.ok).toBe(false);

    const unknownKey = parseWidgetSettings('gauge', { source: 'openrouter' });
    expect(unknownKey.ok).toBe(false);

    const hello = parseWidgetSettings('hello', { days: 3 });
    expect(hello.ok).toBe(false);
  });

  it('accepts Weather display choices and rejects unknown or mistyped keys', () => {
    const settings = {
      showIcon: false,
      showPrecipitation: true,
      precipitationStyle: 'line',
    };
    expect(parseWidgetSettings('weather', settings)).toEqual({
      ok: true,
      settings,
    });
    expect(parseWidgetSettings('weather', {})).toEqual({
      ok: true,
      settings: undefined,
    });
    expect(
      parseWidgetSettings('weather', { precipitationStyle: 'dots' }).ok,
    ).toBe(false);
    expect(parseWidgetSettings('weather', { showIcon: 'yes' }).ok).toBe(false);
    expect(parseWidgetSettings('weather', { showRain: true }).ok).toBe(false);
  });

  it('fills Weather defaults for unset or invalid stored settings', () => {
    expect(readWeatherSettings(undefined)).toEqual(DEFAULT_WEATHER_SETTINGS);
    expect(
      readWeatherSettings({ showIcon: false, precipitationStyle: 'line' }),
    ).toEqual({
      ...DEFAULT_WEATHER_SETTINGS,
      showIcon: false,
      precipitationStyle: 'line',
    });
    expect(readWeatherSettings({ precipitationStyle: 'dots' })).toEqual(
      DEFAULT_WEATHER_SETTINGS,
    );
  });
});

describe('gauge source selection', () => {
  it('lets two gauge widgets show different providers', async () => {
    const openRouter = await renderGauge('gauge', { provider: 'openrouter' });
    const claude = await renderGauge('gauge', { provider: 'anthropic' });
    const auto = await renderGauge('gauge', undefined);

    expect(openRouter).not.toEqual(claude);
    expect(auto).not.toEqual(openRouter);
  });

  it('shows the placeholder when the chosen provider has no readings', async () => {
    const onlyOpenRouter: WidgetData = {
      ...data,
      gauges: gauges.filter((gauge) => gauge.provider === 'openrouter'),
    };
    const openRouter = await renderGauge('gauge', { provider: 'openrouter' }, onlyOpenRouter);
    const claude = await renderGauge('gauge', { provider: 'anthropic' }, onlyOpenRouter);
    expect(openRouter).not.toEqual(claude);
  });

  it('applies the same source choice to the sparkline', async () => {
    const openRouter = await renderGauge(
      'gauge-sparkline',
      { provider: 'openrouter' },
    );
    const claude = await renderGauge('gauge-sparkline', { provider: 'anthropic' });
    expect(openRouter).not.toEqual(claude);
  });
});

async function renderGauge(
  type: 'gauge' | 'gauge-sparkline',
  settings: Readonly<Record<string, unknown>> | undefined,
  widgetData: WidgetData = data,
): Promise<Uint8Array> {
  const layout: Layout = {
    id: 'test',
    widgets: [
      {
        id: 'g',
        widget: widgetFor(type)!,
        type,
        settings,
        box: { x: 0, y: 0, w: 800, h: 160 },
      },
    ],
  };
  return (await render(layout, widgetData)).gray2;
}
