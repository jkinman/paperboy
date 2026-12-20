import { z } from 'zod';

import type { SourceFetchContext } from '../api/deps';
import type { Units, WeatherLocation } from '../settings/settings';
import type { SourceDefinition, SourceSchema } from './registry';

export const WEATHER_SOURCE_ID = 'weather';

export const WEATHER_INTERVAL_MS = 15 * 60_000;

export const WEATHER_HOURS = 24;

export interface WeatherHour {
  readonly time: string;
  readonly probability: number;
  readonly precipitation: number;
}

export interface WeatherData {
  readonly location: string;
  readonly units: {
    readonly temperature: string;
    readonly precipitation: string;
  };
  readonly current: {
    readonly temperature: number;
    readonly code: number;
    readonly condition: string;
  };
  readonly today: {
    readonly high: number;
    readonly low: number;
  };
  readonly hours: readonly WeatherHour[];
}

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

export const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';

export const OPEN_METEO_GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';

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

export type Geocoder = (name: string) => Promise<WeatherLocation | null>;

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

export const geocodeLocation = createGeocoder();

export function weatherRequestUrl(location: WeatherLocation, units: Units): string {
  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: 'temperature_2m,weather_code',
    hourly: 'precipitation_probability,precipitation',
    daily: 'temperature_2m_max,temperature_2m_min',
    timezone: 'auto',
    forecast_days: '2',
    temperature_unit: units === 'imperial' ? 'fahrenheit' : 'celsius',
    precipitation_unit: units === 'imperial' ? 'inch' : 'mm',
  });
  return `${OPEN_METEO_URL}?${params.toString()}`;
}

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

export type WeatherFetcher = (
  context: SourceFetchContext,
) => Promise<WeatherData>;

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

export const weatherFetcher = createWeatherFetcher();

export const weatherSource: SourceDefinition = {
  id: WEATHER_SOURCE_ID,
  intervalMs: WEATHER_INTERVAL_MS,
  schema: weatherDataSchema,
};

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

export function describeWeather(code: number): string {
  return WEATHER_CONDITIONS[code] ?? 'Unknown';
}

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
