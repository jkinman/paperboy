/**
 * The Settings page's server-side module (web/SPEC.md → Dashboard screens →
 * Settings).
 *
 * The page renders a form of plain fields; this module is the one place that
 * turns those strings into typed {@link Settings}, validating as it goes so a
 * mistyped timezone or budget line is reported rather than stored. It wraps the
 * settings store, which is what sources and widgets actually read.
 */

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

/** What the Settings form shows after a submit. */
export interface SettingsFormState {
  readonly ok: boolean;
  /** A sentence for the UI: what was saved, or what to fix. */
  readonly message: string;
  /** The settings as stored after the attempt. */
  readonly settings: Settings;
}

/** Parses a form and saves it; never throws, so the form can show the reason. */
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

/** Turns the Settings form's fields into a typed patch, or the first problem. */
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

  return {
    ok: true,
    patch: {
      timezone,
      units,
      budgets: budgets.budgets,
    },
    weatherLocationName: field(form, 'weatherLocationName').trim(),
  };
}

type LocationResult =
  | { readonly ok: true; readonly location: WeatherLocation | null }
  | { readonly ok: false; readonly message: string };

/**
 * Turns the typed city name into coordinates: blank turns weather off, an
 * unchanged name keeps the stored coordinates (no needless lookup), and a new
 * name is geocoded.
 */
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

/** One `provider = amount` per line, blank lines ignored. */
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

/** Whether the runtime's `Intl` accepts `timezone` as an IANA zone. */
function isTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}
