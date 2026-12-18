/**
 * The app's settings (web/SPEC.md → Dashboard screens → Settings).
 *
 * Timezone, units, weather location and weekly budgets, held as one row and read
 * by both sources (through their fetch context) and widgets (through the frame's
 * inputs). Values are typed here, and a partial write merges into what is
 * stored, so the Settings form can save one field without disturbing the rest.
 */

import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { settings } from '../db/schema';

/** The unit system the owner reads temperatures and distances in. */
export type Units = 'metric' | 'imperial';

/** The coarse location the weather source fetches for. */
export interface WeatherLocation {
  readonly name: string;
  readonly latitude: number;
  readonly longitude: number;
}

/** Everything on the Settings page, and everything sources and widgets read. */
export interface Settings {
  /** An IANA timezone, e.g. `Europe/London`. */
  readonly timezone: string;
  readonly units: Units;
  /** Null until the owner sets a location; the weather source needs one. */
  readonly weatherLocation: WeatherLocation | null;
  /** A weekly budget per provider id (web/SPEC.md → Gauges → Budget). */
  readonly budgets: Readonly<Record<string, number>>;
}

/** What the app uses before the owner saves anything: safe and locale-neutral. */
export const DEFAULT_SETTINGS: Settings = {
  timezone: 'UTC',
  units: 'metric',
  weatherLocation: null,
  budgets: {},
};

/** The single settings row's id. */
export const SETTINGS_ID = 'app';

/** Reads the settings, or the defaults before anything has been saved. */
export async function readSettings(db: Db): Promise<Settings> {
  const rows = await db
    .select()
    .from(settings)
    .where(eq(settings.id, SETTINGS_ID))
    .limit(1);
  const row = rows[0];
  if (row === undefined) {
    return DEFAULT_SETTINGS;
  }
  return {
    timezone: row.timezone,
    units: row.units === 'imperial' ? 'imperial' : 'metric',
    weatherLocation: decodeLocation(row.weatherLocation),
    budgets: decodeBudgets(row.budgets),
  };
}

/** Merges `patch` into the stored settings and returns the saved result. */
export async function writeSettings(
  db: Db,
  patch: Partial<Settings>,
  now: Date = new Date(),
): Promise<Settings> {
  const next: Settings = { ...(await readSettings(db)), ...patch };
  const values = {
    id: SETTINGS_ID,
    timezone: next.timezone,
    units: next.units,
    weatherLocation:
      next.weatherLocation === null ? null : JSON.stringify(next.weatherLocation),
    budgets: JSON.stringify(next.budgets),
    updatedAt: now,
  };
  await db
    .insert(settings)
    .values(values)
    .onConflictDoUpdate({ target: settings.id, set: values });
  return next;
}

function decodeLocation(text: string | null): WeatherLocation | null {
  const value = decodeJson(text);
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const location = value as Record<string, unknown>;
  if (
    typeof location.name !== 'string' ||
    typeof location.latitude !== 'number' ||
    typeof location.longitude !== 'number'
  ) {
    return null;
  }
  return {
    name: location.name,
    latitude: location.latitude,
    longitude: location.longitude,
  };
}

function decodeBudgets(text: string): Record<string, number> {
  const value = decodeJson(text);
  if (typeof value !== 'object' || value === null) {
    return {};
  }
  const budgets: Record<string, number> = {};
  for (const [provider, amount] of Object.entries(value)) {
    if (typeof amount === 'number' && Number.isFinite(amount)) {
      budgets[provider] = amount;
    }
  }
  return budgets;
}

function decodeJson(text: string | null): unknown {
  if (text === null) {
    return null;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}
