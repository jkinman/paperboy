import type { Db } from '../db/client';
import {
  DEFAULT_SETTINGS,
  readSettings,
  writeSettings,
  type Settings,
  type Units,
  type WeatherLocation,
} from '../settings/settings';
import { geocodeLocation, type Geocoder } from '../sources/weather';

export interface SettingsFormState {
  readonly ok: boolean;
  readonly message: string;
  readonly settings: Settings;
}

export async function applySettingsForm(
  db: Db,
  form: FormData,
  now: Date,
  geocode: Geocoder = geocodeLocation,
): Promise<SettingsFormState> {
  const parsed = settingsFromForm(form);
  if (!parsed.ok) {
    return { ok: false, message: parsed.message, settings: await readSettings(db) };
  }
  const current = await readSettings(db);
  const resolved = await resolveLocation(
    parsed.weatherLocationName,
    current.weatherLocation,
    geocode,
  );
  if (!resolved.ok) {
    return { ok: false, message: resolved.message, settings: current };
  }
  const settings = await writeSettings(
    db,
    { ...parsed.patch, weatherLocation: resolved.location },
    now,
  );
  return { ok: true, message: 'Saved.', settings };
}

type ParseResult =
  | {
      readonly ok: true;
      readonly patch: Partial<Omit<Settings, 'weatherLocation'>>;
      readonly weatherLocationName: string;
    }
  | { readonly ok: false; readonly message: string };

export function settingsFromForm(form: FormData): ParseResult {
  const timezone = field(form, 'timezone').trim() || DEFAULT_SETTINGS.timezone;
  if (!isTimezone(timezone)) {
    return { ok: false, message: `“${timezone}” is not a known timezone.` };
  }

  const unitsField = field(form, 'units').trim();
  if (unitsField !== 'metric' && unitsField !== 'imperial') {
    return { ok: false, message: 'Units must be metric or imperial.' };
  }
  const units: Units = unitsField;

  const budgets = budgetsFromForm(field(form, 'budgets'));
  if (!budgets.ok) {
    return { ok: false, message: budgets.message };
  }

  const startMinute = parseTimeOfDay(field(form, 'quietHoursStart'));
  const endMinute = parseTimeOfDay(field(form, 'quietHoursEnd'));
  const hasQuietHours =
    field(form, 'quietHoursStart') !== '' || field(form, 'quietHoursEnd') !== '';
  if (hasQuietHours && (startMinute === null || endMinute === null)) {
    return { ok: false, message: 'Quiet hours need a start and end time.' };
  }

  return {
    ok: true,
    patch: {
      timezone,
      units,
      budgets: budgets.budgets,
      ...(hasQuietHours
        ? {
            quietHours: {
              enabled: field(form, 'quietHoursEnabled') !== '',
              startMinute: startMinute!,
              endMinute: endMinute!,
            },
          }
        : {}),
    },
    weatherLocationName: field(form, 'weatherLocationName').trim(),
  };
}

type LocationResult =
  | { readonly ok: true; readonly location: WeatherLocation | null }
  | { readonly ok: false; readonly message: string };

async function resolveLocation(
  name: string,
  current: WeatherLocation | null,
  geocode: Geocoder,
): Promise<LocationResult> {
  if (name === '') {
    return { ok: true, location: null };
  }
  if (current !== null && current.name.toLowerCase() === name.toLowerCase()) {
    return { ok: true, location: current };
  }
  let found: WeatherLocation | null;
  try {
    found = await geocode(name);
  } catch {
    return {
      ok: false,
      message: `Could not look up “${name}”. Check the server's network connection and try again.`,
    };
  }
  if (found === null) {
    return {
      ok: false,
      message: `Could not find a place called “${name}”. Try a city name, e.g. London.`,
    };
  }
  return { ok: true, location: found };
}

type BudgetsResult =
  | { readonly ok: true; readonly budgets: Record<string, number> }
  | { readonly ok: false; readonly message: string };

function budgetsFromForm(text: string): BudgetsResult {
  const budgets: Record<string, number> = {};
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (line === '') {
      continue;
    }
    const match = /^([A-Za-z0-9_-]+)\s*=\s*(\d+(?:\.\d+)?)$/.exec(line);
    if (match === null) {
      return {
        ok: false,
        message: `Budget lines look like “provider = amount”; got “${line}”.`,
      };
    }
    budgets[match[1]!] = Number(match[2]);
  }
  return { ok: true, budgets };
}

function field(form: FormData, name: string): string {
  return String(form.get(name) ?? '');
}

function parseTimeOfDay(raw: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(raw.trim());
  if (match === null) {
    return null;
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) {
    return null;
  }
  return hour * 60 + minute;
}

function isTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}
