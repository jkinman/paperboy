import { eq } from 'drizzle-orm';

import type { Db } from '../db/client';
import { settings } from '../db/schema';
import { decodeJson } from '../lib/json';

export type Units = 'metric' | 'imperial';

export interface WeatherLocation {
  readonly name: string;
  readonly latitude: number;
  readonly longitude: number;
}

export interface QuietHoursSetting {
  readonly enabled: boolean;
  readonly startMinute: number;
  readonly endMinute: number;
}

export interface Settings {
  readonly timezone: string;
  readonly units: Units;
  readonly weatherLocation: WeatherLocation | null;
  readonly budgets: Readonly<Record<string, number>>;
  readonly quietHours: QuietHoursSetting;
}

export const DEFAULT_QUIET_HOURS: QuietHoursSetting = {
  enabled: false,
  startMinute: 22 * 60,
  endMinute: 7 * 60,
};

export const DEFAULT_SETTINGS: Settings = {
  timezone: 'UTC',
  units: 'metric',
  weatherLocation: null,
  budgets: {},
  quietHours: DEFAULT_QUIET_HOURS,
};

export const SETTINGS_ID = 'app';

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
    quietHours: {
      enabled: row.quietHoursEnabled,
      startMinute: row.quietHoursStartMinute,
      endMinute: row.quietHoursEndMinute,
    },
  };
}

export async function writeSettings(
  db: Db,
  patch: Partial<Settings>,
  now: Date,
): Promise<Settings> {
  const current = await readSettings(db);
  const next: Settings = {
    ...current,
    ...patch,
    quietHours: { ...current.quietHours, ...patch.quietHours },
  };
  const values = {
    id: SETTINGS_ID,
    timezone: next.timezone,
    units: next.units,
    weatherLocation:
      next.weatherLocation === null ? null : JSON.stringify(next.weatherLocation),
    budgets: JSON.stringify(next.budgets),
    quietHoursEnabled: next.quietHours.enabled,
    quietHoursStartMinute: next.quietHours.startMinute,
    quietHoursEndMinute: next.quietHours.endMinute,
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
