import type { Db } from '../db/client';
import { clamp } from '../lib/clamp';
import type { Settings } from '../settings/settings';
import { weekBounds } from './reset';
import { gaugeIdOf, readLatestReadings } from './store';
import type { Gauge, Reading } from './types';

export interface GaugeContext {
  readonly now: Date;
  readonly timezone: string;
  readonly budget?: number;
}

export async function readGauges(
  db: Db,
  settings: Settings,
  now: Date,
): Promise<Gauge[]> {
  const latest = await readLatestReadings(db);
  return latest
    .map((reading) =>
      computeGauge(reading, {
        now,
        timezone: settings.timezone,
        budget: settings.budgets[reading.provider],
      }),
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function computeGauge(reading: Reading, context: GaugeContext): Gauge {
  const base = {
    id: gaugeIdOf(reading),
    provider: reading.provider,
    window: reading.window,
    label: reading.label,
    kind: reading.kind,
    at: reading.at,
  };

  if (reading.kind === 'allowance') {
    const capacity = reading.limit;
    return {
      ...base,
      capacity,
      remaining: clamp(reading.limit - reading.used, 0, capacity),
      resetsAt: reading.resetsAt,
    };
  }

  const budget = context.budget;
  if (budget !== undefined && budget > 0) {
    return {
      ...base,
      capacity: budget,
      remaining: clamp(reading.balance, 0, budget),
      resetsAt: weekBounds(context.timezone, context.now).reset,
    };
  }

  const capacity = reading.topUp > 0 ? reading.topUp : reading.balance;
  return {
    ...base,
    capacity,
    remaining: clamp(reading.balance, 0, capacity),
    resetsAt: reading.resetsAt ?? null,
  };
}
