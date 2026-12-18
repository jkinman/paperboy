/**
 * The usage/gauge model's shapes (web/SPEC.md → Modules → Usage/gauge model;
 * GLOSSARY.md → Usage).
 *
 * A provider's source **emits readings**: snapshots of one gauge. A reading is
 * either an **allowance** (an amount that refills at each reset, e.g. Claude's
 * weekly limit) or a **balance** (prepaid credit, measured against a weekly
 * budget or the last top-up). Normalising into these two shapes is the whole
 * contract — adding a provider means adding a source that emits them, and
 * nothing in the model or the widget changes.
 */

/** The two kinds of usage a provider reports. */
export type ReadingKind = 'allowance' | 'balance';

/** Fields every reading carries, whatever its kind. */
export interface ReadingBase {
  /** The provider, e.g. `anthropic` or `openrouter`. */
  readonly provider: string;
  /**
   * Which window this gauge is: `week`, `5h`, `balance`, … A provider can have
   * several (Claude's weekly and 5-hour limits). The label is for the panel.
   */
  readonly window: string;
  /** A short human label, e.g. `Weekly` or `5-hour`. */
  readonly label: string;
  /** The instant the reading was taken. */
  readonly at: Date;
}

/** An amount of usage that refills at each reset. */
export interface AllowanceReading extends ReadingBase {
  readonly kind: 'allowance';
  /** The allowance's size, in the provider's unit (percent, dollars, …). */
  readonly limit: number;
  /** How much of it has been used; remaining is `limit - used`. */
  readonly used: number;
  /** When the allowance next refills. */
  readonly resetsAt: Date;
}

/** Prepaid credit with no reset of its own. */
export interface BalanceReading extends ReadingBase {
  readonly kind: 'balance';
  /** The credit remaining. */
  readonly balance: number;
  /**
   * The provider's credit cap (OpenRouter's key `limit`). Used as the gauge's
   * size only when the reading history shows no top-up to measure against.
   */
  readonly topUp: number;
  /** A provider-imposed reset, if any; usually null for prepaid credit. */
  readonly resetsAt?: Date | null;
}

/** One reading of one gauge. */
export type Reading = AllowanceReading | BalanceReading;

/**
 * A gauge: what a widget shows. Everything is derived from the readings and the
 * owner's settings, always as **remaining**, never as used.
 */
export interface Gauge {
  /** `provider.window`, e.g. `anthropic.week`. */
  readonly id: string;
  readonly provider: string;
  readonly window: string;
  readonly label: string;
  readonly kind: ReadingKind;
  /** The gauge's full size (the allowance limit, or the budget/top-up). */
  readonly capacity: number;
  /** What is left, clamped to `0…capacity`. */
  readonly remaining: number;
  /** When the gauge next refills, or null when it does not. */
  readonly resetsAt: Date | null;
  /** The recent fall, in units per hour; 0 when level or rising. */
  readonly burnRate: number;
  /** When the gauge hits empty at `burnRate`, or null when it will not. */
  readonly projection: Date | null;
  /** Whether the projection lands before the next reset. */
  readonly warning: boolean;
  /** When the newest reading was taken. */
  readonly at: Date;
}
