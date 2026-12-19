/**
 * The Open-Meteo weather source (web/SPEC.md → v1 sources and widgets →
 * Weather + precipitation; ticket #20).
 *
 * Open-Meteo needs no key: one GET for the coarse location set in Settings
 * returns the current conditions, today's high and low, and the hourly
 * probability and amount of precipitation. The response is normalised into the
 * small {@link WeatherData} the weather widget renders, and the request follows
 * the owner's Settings for the location and the units (metric or imperial).
 *
 * The fetch is injected ({@link createWeatherFetcher}) and the parse is a pure
 * function of a recorded response, so tests run with no network and no clock.
 */

import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { Units, WeatherLocation } from '../settings/settings';
import type { SourceDefinition, SourceSchema } from './registry';

/** The source's id, as the registry, fetcher record and widget data key it. */
export const WEATHER_SOURCE_ID = 'weather';

/** Open-Meteo updates at most hourly, so a quarter-hour refresh is plenty. */
export const WEATHER_INTERVAL_MS = 15 * 60_000;

/** How many hourly steps the precipitation chart shows: the next 24 hours. */
export const WEATHER_HOURS = 24;

/** One hour of the precipitation outlook. */
export interface WeatherHour {
  /** Local wall-clock time `YYYY-MM-DDTHH:00`, exactly as Open-Meteo reports it. */
  readonly time: string;
  /** Probability of precipitation, percent (0–100). */
  readonly probability: number;
  /** Precipitation amount in the response's unit (`mm` or `inch`). */
  readonly precipitation: number;
}

/** The normalised value the weather widget renders. */
export interface WeatherData {
  /** The owner's name for the location, e.g. `London`. */
  readonly location: string;
  /** The unit labels Open-Meteo returned, e.g. `°C` and `mm`. */
  readonly units: {
    readonly temperature: string;
    readonly precipitation: string;
  };
  /** The conditions right now. */
  readonly current: {
    readonly temperature: number;
    readonly code: number;
    readonly condition: string;
  };
  /** Today's high and low. */
  readonly today: {
    readonly high: number;
    readonly low: number;
  };
  /** The next {@link WEATHER_HOURS} hours (24), oldest first. */
  readonly hours: readonly WeatherHour[];
}

/** Validates a normalised value before it is stored (the registry's hook). */
export const weatherDataSchema: SourceSchema = z.object({
  location: z.string(),
  units: z.object({ temperature: z.string(), precipitation: z.string() }),
  current: z.object({
    temperature: z.number(),
    code: z.number(),
    condition: z.string(),
  }),
  today: z.object({ high: z.number(), low: z.number() }),
  hours: z.array(
    z.object({ time: z.string(), probability: z.number(), precipitation: z.number() }),
  ),
});

/** The subset of an Open-Meteo response this source needs. */
const openMeteoSchema = z.object({
  current: z.object({
    time: z.string(),
    temperature_2m: z.number(),
    weather_code: z.number(),
  }),
  current_units: z.object({ temperature_2m: z.string() }),
  hourly: z.object({
    time: z.array(z.string()),
    precipitation_probability: z.array(z.number()),
    precipitation: z.array(z.number()),
  }),
  hourly_units: z.object({ precipitation: z.string() }),
  daily: z.object({
    temperature_2m_max: z.array(z.number()),
    temperature_2m_min: z.array(z.number()),
  }),
});

/** The Open-Meteo forecast endpoint; no key, no host to configure. */
export const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';

/** The keyless Open-Meteo geocoding endpoint: a city name in, coordinates out. */
export const OPEN_METEO_GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';

/** The subset of a geocoding response this app needs. */
const geocodingSchema = z.object({
  results: z
    .array(
      z.object({
        name: z.string(),
        latitude: z.number(),
        longitude: z.number(),
      }),
    )
    .optional(),
});

/** Resolves a place name to a coarse {@link WeatherLocation}, or null if unknown. */
export type Geocoder = (name: string) => Promise<WeatherLocation | null>;

/**
 * Builds the geocoder, with the network injected so tests can drive it from a
 * recorded response. The first match is used; the stored name is the
 * geocoder's canonical spelling of the place.
 */
export function createGeocoder(
  fetchGeocode: typeof globalThis.fetch = globalThis.fetch,
): Geocoder {
  return async (name) => {
    const params = new URLSearchParams({
      name,
      count: '1',
      language: 'en',
      format: 'json',
    });
    const response = await fetchGeocode(`${OPEN_METEO_GEOCODING_URL}?${params.toString()}`);
    if (!response.ok) {
      throw new Error(`open-meteo geocoding responded ${response.status}`);
    }
    const parsed = geocodingSchema.parse(await response.json());
    const match = parsed.results?.[0];
    if (match === undefined) {
      return null;
    }
    return {
      name: match.name,
      latitude: match.latitude,
      longitude: match.longitude,
    };
  };
}

/** The real geocoder the Settings form uses. */
export const geocodeLocation = createGeocoder();

/** The request for `location`, in the units the owner reads. */
export function weatherRequestUrl(location: WeatherLocation, units: Units): string {
  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: 'temperature_2m,weather_code',
    hourly: 'precipitation_probability,precipitation',
    daily: 'temperature_2m_max,temperature_2m_min',
    timezone: 'auto',
    // Two days so the 24-hour window always has 24 hours ahead of "now".
    forecast_days: '2',
    temperature_unit: units === 'imperial' ? 'fahrenheit' : 'celsius',
    precipitation_unit: units === 'imperial' ? 'inch' : 'mm',
  });
  return `${OPEN_METEO_URL}?${params.toString()}`;
}

/**
 * Normalises a recorded Open-Meteo response for `locationName` into the value
 * the widget renders. Throws when the response is not the shape we asked for.
 */
export function parseWeatherResponse(raw: unknown, locationName: string): WeatherData {
  const response = openMeteoSchema.parse(raw);

  const startHour = `${response.current.time.slice(0, 13)}:00`;
  const start = Math.max(0, response.hourly.time.indexOf(startHour));
  const hours: WeatherHour[] = [];
  for (
    let index = start;
    index < response.hourly.time.length && hours.length < WEATHER_HOURS;
    index += 1
  ) {
    hours.push({
      time: response.hourly.time[index],
      probability: response.hourly.precipitation_probability[index] ?? 0,
      precipitation: response.hourly.precipitation[index] ?? 0,
    });
  }

  const temperature = response.current.temperature_2m;
  return {
    location: locationName,
    units: {
      temperature: response.current_units.temperature_2m,
      precipitation: response.hourly_units.precipitation,
    },
    current: {
      temperature,
      code: response.current.weather_code,
      condition: describeWeather(response.current.weather_code),
    },
    today: {
      high: response.daily.temperature_2m_max[0] ?? temperature,
      low: response.daily.temperature_2m_min[0] ?? temperature,
    },
    hours,
  };
}

/** A weather fetcher: the `SourceFetcher` shape, but typed to its value. */
export type WeatherFetcher = (
  context: SourceFetchContext,
) => Promise<WeatherData>;

/**
 * Builds the source's fetcher, with the network injected so tests can drive it
 * from a recorded response. Without a configured location there is nothing to
 * fetch for, so it fails with a message the Sources page can show.
 */
export function createWeatherFetcher(
  fetchWeather: typeof globalThis.fetch = globalThis.fetch,
): WeatherFetcher {
  return async ({ settings, signal }) => {
    const location = settings.weatherLocation;
    if (location === null) {
      throw new Error('weather location is not set (Settings → Weather location)');
    }
    const response = await fetchWeather(weatherRequestUrl(location, settings.units), {
      signal,
    });
    if (!response.ok) {
      throw new Error(`open-meteo responded ${response.status}`);
    }
    return parseWeatherResponse(await response.json(), location.name);
  };
}

/** The real fetcher the runtime wires into its source fetchers. */
export const weatherFetcher = createWeatherFetcher();

/** The weather source, as the registry stores it. */
export const weatherSource: SourceDefinition = {
  id: WEATHER_SOURCE_ID,
  intervalMs: WEATHER_INTERVAL_MS,
  schema: weatherDataSchema,
};

/** WMO weather codes → the short words the panel shows. */
const WEATHER_CONDITIONS: Readonly<Record<number, string>> = {
  0: 'Clear',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  56: 'Freezing drizzle',
  57: 'Freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Light showers',
  81: 'Showers',
  82: 'Heavy showers',
  85: 'Snow showers',
  86: 'Snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Thunderstorm with hail',
};

/** The short description of a WMO weather code. */
export function describeWeather(code: number): string {
  return WEATHER_CONDITIONS[code] ?? 'Unknown';
}

/** The widget data side: reads a stored {@link WeatherData}, or null. */
export function isWeatherData(value: unknown): value is WeatherData {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const weather = value as Partial<WeatherData>;
  return (
    typeof weather.location === 'string' &&
    typeof weather.units === 'object' &&
    weather.units !== null &&
    typeof weather.current === 'object' &&
    weather.current !== null &&
    typeof weather.today === 'object' &&
    weather.today !== null &&
    Array.isArray(weather.hours)
  );
}
