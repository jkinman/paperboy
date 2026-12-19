import type { Db } from '../db/client';
import { clamp } from '../lib/clamp';
import type { Settings } from '../settings/settings';
import { weekBounds } from './reset';
import { gaugeIdOf, readLatestReadings, readReadings } from './store';
import type { BalanceReading, Gauge, Reading } from './types';

export const BURN_RATE_WINDOW_MS = 24 * 60 * 60_000;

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
  const newestPerGauge = await readLatestReadings(db);

  const gauges: Gauge[] = [];
  for (const newest of newestPerGauge) {
    const since = new Date(newest.at.getTime() - BURN_RATE_WINDOW_MS);
    const group = await readReadings(db, {
      gaugeId: gaugeIdOf(newest),
      since,
    });
    const gauge = computeGauge(group, {
      now,
      timezone: settings.timezone,
      budget: settings.budgets[newest.provider],
    });
    if (gauge !== null) {
      gauges.push(gauge);
    }
  }

  return gauges.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function computeGauge(
  readings: readonly Reading[],
  context: GaugeContext,
): Gauge | null {
  if (readings.length === 0) {
    return null;
  }

  const sorted = [...readings].sort(
    (a, b) => a.at.getTime() - b.at.getTime(),
  );
  const latest = sorted[sorted.length - 1]!;

  const shape = gaugeShape(sorted, latest, context);
  const burnRate = burnRateOf(shape.window, shape.capacity, latest.at);
  const projection = project(shape.remaining, burnRate, latest.at);
  const warning =
    projection !== null &&
    shape.resetsAt !== null &&
    projection.getTime() < shape.resetsAt.getTime();

  return {
    id: gaugeIdOf(latest),
    provider: latest.provider,
    window: latest.window,
    label: latest.label,
    kind: latest.kind,
    capacity: shape.capacity,
    remaining: shape.remaining,
    resetsAt: shape.resetsAt,
    burnRate,
    projection,
    warning,
    at: latest.at,
  };
}

interface GaugeShape {
  readonly capacity: number;
  readonly remaining: number;
  readonly resetsAt: Date | null;
  readonly window: readonly Reading[];
}

function gaugeShape(
  sorted: readonly Reading[],
  latest: Reading,
  context: GaugeContext,
): GaugeShape {
  if (latest.kind === 'allowance') {
    const capacity = latest.limit;
    const reset = latest.resetsAt.getTime();
    return {
      capacity,
      remaining: clamp(latest.limit - latest.used, 0, capacity),
      resetsAt: latest.resetsAt,
      window: sorted.filter(
        (reading) =>
          reading.kind === 'allowance' && reading.resetsAt.getTime() === reset,
      ),
    };
  }

  const budget = context.budget;
  if (budget !== undefined && budget > 0) {
    const bounds = weekBounds(context.timezone, context.now);
    return {
      capacity: budget,
      remaining: clamp(latest.balance, 0, budget),
      resetsAt: bounds.reset,
      window: sorted.filter(
        (reading) => reading.at.getTime() >= bounds.start.getTime(),
      ),
    };
  }

  const capacity = balanceCapacity(sorted, latest);
  return {
    capacity,
    remaining: clamp(latest.balance, 0, capacity),
    resetsAt: latest.resetsAt ?? null,
    window: sorted,
  };
}

function balanceCapacity(
  sorted: readonly Reading[],
  latest: BalanceReading,
): number {
  for (let index = sorted.length - 1; index > 0; index -= 1) {
    const rose = balanceOf(sorted[index]!) - balanceOf(sorted[index - 1]!);
    if (rose > 0) {
      return balanceOf(sorted[index]!);
    }
  }
  return latest.topUp > 0 ? latest.topUp : latest.balance;
}

function balanceOf(reading: Reading): number {
  return reading.kind === 'balance'
    ? reading.balance
    : reading.limit - reading.used;
}

function burnRateOf(
  readings: readonly Reading[],
  capacity: number,
  anchor: Date,
): number {
  const from = anchor.getTime() - BURN_RATE_WINDOW_MS;
  const recent = readings
    .filter((reading) => reading.at.getTime() >= from)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const sinceRise = recent.slice(lastRiseIndex(recent, capacity));
  if (sinceRise.length < 2) {
    return 0;
  }

  const oldest = sinceRise[0]!;
  const newest = sinceRise[sinceRise.length - 1]!;
  const hours = (newest.at.getTime() - oldest.at.getTime()) / 3_600_000;
  if (hours <= 0) {
    return 0;
  }

  const drop = remainingOf(oldest, capacity) - remainingOf(newest, capacity);
  return drop > 0 ? drop / hours : 0;
}

function lastRiseIndex(readings: readonly Reading[], capacity: number): number {
  for (let index = readings.length - 1; index > 0; index -= 1) {
    if (
      remainingOf(readings[index]!, capacity) >
      remainingOf(readings[index - 1]!, capacity)
    ) {
      return index;
    }
  }
  return 0;
}

function project(
  remaining: number,
  burnRate: number,
  at: Date,
): Date | null {
  if (remaining <= 0) {
    return at;
  }
  if (burnRate <= 0) {
    return null;
  }
  return new Date(at.getTime() + (remaining / burnRate) * 3_600_000);
}

function remainingOf(reading: Reading, capacity: number): number {
  return reading.kind === 'allowance'
    ? clamp(reading.limit - reading.used, 0, capacity)
    : clamp(reading.balance, 0, capacity);
}
