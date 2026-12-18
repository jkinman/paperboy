/**
 * The source registry (web/SPEC.md → Modules → Source registry).
 *
 * A **source** is a data feed the server collects on a schedule: a calendar, a
 * weather forecast, a provider's usage figures. Each is described by one small
 * record — an `id`, a refresh `intervalMs`, the credentials it needs and an
 * optional schema — while its fetcher is injected (see `SourceFetchers` in
 * `../api/deps`), which is what lets tests drive sources without the network.
 *
 * A source with no `intervalMs` is **push-fed**: it receives pushes (reporter
 * data) instead of being fetched, so the cron skips it.
 */

import type { Reading } from '../gauges';

/** A value validator, structurally compatible with a zod schema. */
export interface SourceSchema {
  safeParse(
    value: unknown,
  ):
    | { readonly success: true; readonly data: unknown }
    | { readonly success: false; readonly error: { readonly message: string } };
}

/** One machine's most recent push of a push-fed source, for combining. */
export interface IngestPushSample {
  /** The body that machine pushed, already validated. */
  readonly value: unknown;
  /** When that machine pushed it. */
  readonly at: Date;
}

/**
 * How a push-fed source turns reporters' pushes into its value and its gauges
 * (web/SPEC.md → Modules → Ingest service: "validates reporter pushes per
 * source with zod ... stores per-machine values and sums them per source").
 *
 * `combine` gets one sample per machine and returns the single value the source
 * keeps, which is what "summed per source" means for this source; `readings`
 * maps that value onto the gauge model, and is empty for a source that feeds no
 * gauge.
 */
export interface IngestDefinition {
  /** Validates one machine's push body. */
  readonly schema: SourceSchema;
  /** Combines the machines' latest pushes into the stored source value. */
  readonly combine: (samples: readonly IngestPushSample[]) => unknown;
  /** The gauge readings the combined value describes; empty for non-gauges. */
  readonly readings: (value: unknown, at: Date) => readonly Reading[];
}

/** One source's definition: how often to fetch it and what it needs. */
export interface SourceDefinition {
  /** The source id the fetcher is keyed by, e.g. `weather`. */
  readonly id: string;
  /** Refresh interval in milliseconds; absent for a push-fed source. */
  readonly intervalMs?: number;
  /** Environment variables (Doppler secrets) this source needs to run. */
  readonly credentials?: readonly string[];
  /** Validates each fetched value; a value that fails is recorded as an error. */
  readonly schema?: SourceSchema;
  /**
   * Turns a **fetched** value into the gauge readings it implies (web/SPEC.md →
   * Gauges): the cron records them as well as the value. A push-fed source maps
   * its readings inside `ingest` instead; a source with neither feeds no gauge.
   */
  readonly readings?: (value: unknown, at: Date) => readonly Reading[];
  /** Present when the source is push-fed: how to validate and combine pushes. */
  readonly ingest?: IngestDefinition;
}

/** The set of sources the server knows about, in registration order. */
export interface SourceRegistry {
  /** Every source, in registration order (the order the Sources page shows). */
  definitions(): readonly SourceDefinition[];
  /** The definition for `id`, or undefined when it is not registered. */
  get(id: string): SourceDefinition | undefined;
}

/** Builds a registry from definitions; duplicate ids are a programming error. */
export function createSourceRegistry(
  definitions: readonly SourceDefinition[] = [],
): SourceRegistry {
  const byId = new Map<string, SourceDefinition>();
  for (const definition of definitions) {
    if (byId.has(definition.id)) {
      throw new Error(`duplicate source id: ${definition.id}`);
    }
    byId.set(definition.id, definition);
  }
  return {
    definitions: () => definitions,
    get: (id) => byId.get(id),
  };
}
