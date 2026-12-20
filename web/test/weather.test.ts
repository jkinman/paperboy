/**
 * The Open-Meteo weather source and its widget (web/SPEC.md → v1 sources and
 * widgets → Weather + precipitation; ticket #20).
 *
 * Two deterministic, offline seams:
 * - the **source fetcher**, with `fetch` injected, parses a *recorded*
 *   Open-Meteo response (the fixtures under `test/fixtures/`) and follows the
 *   settings for the location and units;
 * - the **golden frame** seam renders the weather layout for a dry day and a
 *   rainy day to committed `gray2`/`bw1` bytes and a reviewable PNG.
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

import {
  WIDGETS,
  render,
  weatherQuantiseRegions,
  weatherWidget,
  type WidgetData,
} from '../src/rendering';
import { weatherLayout } from '../src/rendering/layouts/weather';
import type { Settings, WeatherLocation } from '../src/settings/settings';
import {
  OPEN_METEO_GEOCODING_URL,
  createGeocoder,
  createWeatherFetcher,
  weatherRequestUrl,
  weatherSource,
  type WeatherData,
} from '../src/sources/weather';
import { createApiHarness, type ApiHarness } from './api-harness';
import { expectGoldenFrame } from './golden-frame';

const ASWAN: WeatherLocation = { name: 'Aswan', latitude: 24.09, longitude: 32.9 };
const LONDON: WeatherLocation = { name: 'London', latitude: 51.5072, longitude: -0.1276 };

function settingsFor(location: WeatherLocation, units: Settings['units']): Settings {
  return { timezone: 'UTC', units, weatherLocation: location, budgets: {} };
}

const open: ApiHarness[] = [];

afterEach(async () => {
  while (open.length > 0) {
    await open.pop()?.close();
  }
});

async function loadFixture(name: string): Promise<unknown> {
  const path = fileURLToPath(new URL(`./fixtures/${name}.json`, import.meta.url));
  return JSON.parse(await readFile(path, 'utf8')) as unknown;
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

/** The instant the fetcher runs at; weather parsing does not depend on it. */
const FETCHED_AT = new Date('2026-01-01T00:00:00Z');

/** The frame inputs a device renders the weather layout from. */
async function weatherFrameData(
  fixture: string,
  location: WeatherLocation,
  units: Settings['units'] = 'metric',
): Promise<WidgetData> {
  const fetcher = createWeatherFetcher(async () => jsonResponse(await loadFixture(fixture)));
  const weather = await fetcher({ now: FETCHED_AT, settings: settingsFor(location, units) });
  return { sources: { weather }, settings: settingsFor(location, units) };
}

describe('parsing a recorded Open-Meteo response', () => {
  it('turns a dry day into current conditions, today high/low and the next 24 hours', async () => {
    const fetcher = createWeatherFetcher(async () => jsonResponse(await loadFixture('open-meteo-dry')));

    const weather = await fetcher({ now: FETCHED_AT, settings: settingsFor(ASWAN, 'metric') });

    expect(weather.location).toBe('Aswan');
    expect(weather.units).toEqual({ temperature: '°C', precipitation: 'mm' });
    expect(weather.current).toEqual({ temperature: 13.5, code: 0, condition: 'Clear' });
    expect(weather.today).toEqual({ high: 24.1, low: 9.4 });
    // Twenty-four hours, starting at the hour the response's `current.time` names.
    expect(weather.hours).toHaveLength(24);
    expect(weather.hours[0]).toEqual({
      time: '2026-12-19T00:00',
      probability: 0,
      precipitation: 0,
    });
    expect(weather.hours[23].time).toBe('2026-12-19T23:00');
  });

  it('keeps each rainy hour probability and amount', async () => {
    const fetcher = createWeatherFetcher(async () => jsonResponse(await loadFixture('open-meteo-rainy')));

    const weather = await fetcher({ now: FETCHED_AT, settings: settingsFor(LONDON, 'metric') });

    expect(weather.location).toBe('London');
    expect(weather.hours[0]).toEqual({
      time: '2026-12-18T22:00',
      probability: 20,
      precipitation: 0,
    });
    expect(weather.hours[5]).toEqual({
      time: '2026-12-19T03:00',
      probability: 100,
      precipitation: 0.1,
    });
    expect(Math.max(...weather.hours.map((hour) => hour.probability))).toBe(100);
    expect(Math.max(...weather.hours.map((hour) => hour.precipitation))).toBeGreaterThan(0);
  });
});

describe('the weather request follows Settings', () => {
  it('asks for the configured location, in metric by default', () => {
    const url = new URL(weatherRequestUrl(LONDON, 'metric'));

    expect(`${url.origin}${url.pathname}`).toBe('https://api.open-meteo.com/v1/forecast');
    expect(url.searchParams.get('latitude')).toBe('51.5072');
    expect(url.searchParams.get('longitude')).toBe('-0.1276');
    expect(url.searchParams.get('temperature_unit')).toBe('celsius');
    expect(url.searchParams.get('precipitation_unit')).toBe('mm');
  });

  it('asks in Fahrenheit and inches when the owner reads imperial', () => {
    const url = new URL(weatherRequestUrl(LONDON, 'imperial'));

    expect(url.searchParams.get('temperature_unit')).toBe('fahrenheit');
    expect(url.searchParams.get('precipitation_unit')).toBe('inch');
  });

  it('fetches in the settings units and carries their labels into the value', async () => {
    let requested: string | undefined;
    const fetcher = createWeatherFetcher(async (input) => {
      requested = String(input);
      return jsonResponse(await loadFixture('open-meteo-imperial'));
    });

    const weather = await fetcher({ now: FETCHED_AT, settings: settingsFor(LONDON, 'imperial') });

    expect(requested).toContain('temperature_unit=fahrenheit');
    expect(requested).toContain('precipitation_unit=inch');
    expect(weather.units).toEqual({ temperature: '°F', precipitation: 'inch' });
    expect(weather.today.high).toBeCloseTo(50.6);
  });

  it('reports a clear error when no weather location is configured', async () => {
    const fetcher = createWeatherFetcher(async () => {
      throw new Error('the network must not be reached without a location');
    });

    await expect(
      fetcher({ now: FETCHED_AT, settings: { ...settingsFor(ASWAN, 'metric'), weatherLocation: null } }),
    ).rejects.toThrow(/weather location/i);
  });
});

describe('looking up a city name', () => {
  it('asks Open-Meteo geocoding for the name and returns its coordinates', async () => {
    let requested: URL | undefined;
    const geocode = createGeocoder(async (input) => {
      requested = new URL(String(input));
      return jsonResponse({
        results: [{ name: 'London', latitude: 51.5072, longitude: -0.1276, country: 'UK' }],
      });
    });

    const location = await geocode('London');

    expect(`${requested?.origin}${requested?.pathname}`).toBe(OPEN_METEO_GEOCODING_URL);
    expect(requested?.searchParams.get('name')).toBe('London');
    expect(requested?.searchParams.get('count')).toBe('1');
    expect(location).toEqual({ name: 'London', latitude: 51.5072, longitude: -0.1276 });
  });

  it('returns null when Open-Meteo knows no such place', async () => {
    const geocode = createGeocoder(async () => jsonResponse({}));
    await expect(geocode('Nowhereville')).resolves.toBeNull();
  });

  it('throws when the geocoding request fails', async () => {
    const geocode = createGeocoder(async () => new Response('down', { status: 503 }));
    await expect(geocode('London')).rejects.toThrow(/geocoding responded 503/);
  });
});

describe('the weather source through the server', () => {
  it('is a keyless, due source whose schema accepts a parsed value', async () => {
    expect(weatherSource.id).toBe('weather');
    expect(weatherSource.intervalMs).toBe(15 * 60_000);
    expect(weatherSource.credentials ?? []).toEqual([]);

    const fetcher = createWeatherFetcher(async () => jsonResponse(await loadFixture('open-meteo-dry')));
    const weather: WeatherData = await fetcher({ now: FETCHED_AT, settings: settingsFor(ASWAN, 'metric') });
    expect(weatherSource.schema?.safeParse(weather).success).toBe(true);
  });

  it('stores a fetched forecast on the cron tick and renders it on the next poll', async () => {
    const api = await createApiHarness({ sources: [weatherSource] });
    open.push(api);
    api.fetchers.set(
      'weather',
      createWeatherFetcher(async () => jsonResponse(await loadFixture('open-meteo-dry'))),
    );
    await api.settings.write({ weatherLocation: ASWAN, units: 'metric' });
    api.frameInputs.set({ layout: weatherLayout });

    const run = await api.runCron();
    expect(run.status).toBe(200);
    expect(run.body?.results).toEqual([{ id: 'weather', status: 'fetched' }]);

    const frame = await api.device().getFrame();
    expect(frame.status).toBe(200);
    expect(frame.body).toHaveLength(96_000);
    expect(frame.gray2).toHaveLength(800 * 480);
  });
});

describe('the weather layout golden frames', () => {
  it('renders a dry day to the committed golden PNG and packed bytes', async () => {
    const frame = await render(weatherLayout, await weatherFrameData('open-meteo-dry', ASWAN));

    expect(frame.gray2).toHaveLength(96_000);
    expect(frame.bw1).toHaveLength(48_000);
    await expectGoldenFrame('weather-dry', frame);
  });

  it('renders a rainy day to the committed golden PNG and packed bytes', async () => {
    const frame = await render(weatherLayout, await weatherFrameData('open-meteo-rainy', LONDON));

    expect(frame.gray2).toHaveLength(96_000);
    await expectGoldenFrame('weather-rainy', frame);
  });

  it('renders the same bytes on every run, from bundled fonts and no network', async () => {
    const data = await weatherFrameData('open-meteo-rainy', LONDON);
    const first = await render(weatherLayout, data);
    const second = await render(weatherLayout, data);

    expect(second.gray2).toEqual(first.gray2);
    expect(second.bw1).toEqual(first.bw1);
  });

  it('offers one Weather widget with configurable sections', async () => {
    expect(WIDGETS.weather).toBe(weatherWidget);
    expect(WIDGETS['weather-precipitation']).toBeUndefined();

    const data = await weatherFrameData('open-meteo-rainy', LONDON);
    const full = await weatherFrame(data, undefined);
    const conditionsOnly = await weatherFrame(data, { showPrecipitation: false });
    const chartOnly = await weatherFrame(data, {
      showLocation: false,
      showIcon: false,
      showCondition: false,
      showTemperature: false,
      showHighLow: false,
    });
    const lineChart = await weatherFrame(data, { precipitationStyle: 'line' });
    const barChart = await weatherFrame(data, { precipitationStyle: 'bars' });
    const noIcon = await weatherFrame(data, { showIcon: false });

    expect(conditionsOnly.gray2).not.toEqual(full.gray2);
    expect(chartOnly.gray2).not.toEqual(full.gray2);
    expect(lineChart.gray2).not.toEqual(full.gray2);
    expect(barChart.gray2).not.toEqual(full.gray2);
    expect(noIcon.gray2).not.toEqual(full.gray2);

    // Every section can be hidden without breaking the renderer.
    const empty = await weatherFrame(data, {
      showLocation: false,
      showIcon: false,
      showCondition: false,
      showTemperature: false,
      showHighLow: false,
      showPrecipitation: false,
    });
    expect(empty.gray2).toHaveLength(96_000);
  });

  it('quantises weather text crisp and dithers only the chart', () => {
    const box = { x: 0, y: 0, w: 800, h: 480 };
    expect(weatherQuantiseRegions(box, undefined)).toEqual([
      { x: 0, y: 0, w: 800, h: 170, mode: 'threshold' },
      { x: 0, y: 170, w: 800, h: 310, mode: 'dither' },
    ]);
    expect(
      weatherQuantiseRegions(box, { showPrecipitation: false }),
    ).toEqual([{ ...box, mode: 'threshold' }]);
    expect(
      weatherQuantiseRegions(box, {
        showLocation: false,
        showIcon: false,
        showCondition: false,
        showTemperature: false,
        showHighLow: false,
      }),
    ).toEqual([{ ...box, mode: 'dither' }]);
  });
});

async function weatherFrame(
  data: WidgetData,
  settings: Readonly<Record<string, unknown>> | undefined,
): Promise<{ readonly gray2: Uint8Array }> {
  return render(
    {
      id: 'weather-settings',
      widgets: [
        {
          id: 'weather',
          type: 'weather',
          widget: weatherWidget,
          settings,
          box: { x: 0, y: 0, w: 800, h: 480 },
        },
      ],
    },
    data,
  );
}
