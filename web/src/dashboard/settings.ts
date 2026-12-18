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
): Promise<SettingsFormState> {
  const parsed = settingsFromForm(form);
  if (!parsed.ok) {
    return { ok: false, message: parsed.message, settings: await readSettings(db) };
  }
  const settings = await writeSettings(db, parsed.patch, now);
  return { ok: true, message: 'Saved.', settings };
}

type ParseResult =
  | { readonly ok: true; readonly patch: Partial<Settings> }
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

  const location = weatherLocationFromForm(form);
  if (!location.ok) {
    return { ok: false, message: location.message };
  }

  const budgets = budgetsFromForm(field(form, 'budgets'));
  if (!budgets.ok) {
    return { ok: false, message: budgets.message };
  }

  return {
    ok: true,
    patch: {
      timezone,
      units,
      weatherLocation: location.location,
      budgets: budgets.budgets,
    },
  };
}

type LocationResult =
  | { readonly ok: true; readonly location: WeatherLocation | null }
  | { readonly ok: false; readonly message: string };

/** All three fields blank means "no location"; otherwise all three must parse. */
function weatherLocationFromForm(form: FormData): LocationResult {
  const name = field(form, 'weatherLocationName').trim();
  const latitude = field(form, 'weatherLocationLatitude').trim();
  const longitude = field(form, 'weatherLocationLongitude').trim();

  if (name === '' && latitude === '' && longitude === '') {
    return { ok: true, location: null };
  }
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (name === '' || latitude === '' || longitude === '' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return {
      ok: false,
      message: 'A location needs a name, a latitude and a longitude.',
    };
  }
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return { ok: false, message: 'Latitude is −90…90 and longitude is −180…180.' };
  }
  return { ok: true, location: { name, latitude: lat, longitude: lon } };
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
