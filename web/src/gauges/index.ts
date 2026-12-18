/**
 * The usage/gauge model (web/SPEC.md → Modules → Usage/gauge model).
 *
 * Providers' sources emit {@link Reading}s — allowances (which reset) and
 * balances (measured against a weekly budget or the last top-up). The model
 * stores them (at most every five minutes per gauge, pruned after ninety days),
 * and turns them into the {@link Gauge}s a widget shows: remaining, burn rate
 * and the projection compared with the next reset.
 *
 * Adding a provider is adding a source that calls {@link recordReadings} with
 * its readings; nothing here and nothing in the gauge widget changes.
 */

export type {
  AllowanceReading,
  BalanceReading,
  Gauge,
  Reading,
  ReadingBase,
  ReadingKind,
} from './types';
export {
  BURN_RATE_WINDOW_MS,
  computeGauge,
  readGauges,
  type GaugeContext,
} from './model';
export {
  gaugeIdOf,
  pruneReadings,
  readReadings,
  recordReadings,
  READING_COALESCE_MS,
  READING_RETENTION_MS,
  type ReadReadingsOptions,
} from './store';
export { weekBounds, type WeekBounds } from './reset';
