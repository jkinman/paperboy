import { clamp } from '../lib/clamp';
import { GROKBOT_SOURCE_ID, isGrokBotUsage } from '../sources/grokbot';
import type { Gauge } from './types';

const WEEK_MS = 7 * 24 * 60 * 60_000;

export type WeekLeft = Readonly<Record<string, number>>;

export function weekLeftPercent(resetsAt: Date, now: Date): number | null {
  const left = resetsAt.getTime() - now.getTime();
  if (Number.isNaN(left) || left <= 0) {
    return null;
  }
  return Math.round(clamp(left / WEEK_MS, 0, 1) * 100);
}

export function readWeekLeft(
  gauges: readonly Gauge[],
  sources: Readonly<Record<string, unknown>>,
  now: Date,
): WeekLeft {
  const resets: [string, Date][] = gauges.flatMap((gauge): [string, Date][] =>
    gauge.kind === 'allowance' && gauge.window === 'week' && gauge.resetsAt !== null
      ? [[gauge.id, gauge.resetsAt]]
      : [],
  );
  const grokBot = sources[GROKBOT_SOURCE_ID];
  if (isGrokBotUsage(grokBot) && grokBot.resetsAt != null) {
    resets.push([GROKBOT_SOURCE_ID, new Date(grokBot.resetsAt)]);
  }
  return Object.fromEntries(
    resets.flatMap(([id, resetsAt]) => {
      const left = weekLeftPercent(resetsAt, now);
      return left === null ? [] : [[id, left]];
    }),
  );
}
