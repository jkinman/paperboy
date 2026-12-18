/**
 * Recording a validated push (web/SPEC.md → Modules → Ingest service).
 *
 * A reporter's push arrives already authenticated and zod-validated against its
 * source's schema (see `../api/ingest.ts`). Recording it is three steps:
 *
 * 1. replace that machine's last value for the source,
 * 2. combine every machine's latest value into the single source value
 *    ("pushes from several machines are summed per source") and store it as the
 *    source's last good value, so the Sources page shows it, and
 * 3. map the combined value onto the gauge model, which is what makes the next
 *    frame different.
 *
 * Reading a new source value changes the frame's inputs, so no invalidation step
 * is needed: the device's next poll renders the new frame.
 */

import type { Db } from '../db/client';
import type { ReporterRow } from '../db/schema';
import { recordReadings } from '../gauges';
import type { SourceDefinition } from '../sources/registry';
import { recordSourceSuccess } from '../sources/state';
import { readReporterPushes, storeReporterPush } from './reporters';

/** Everything one recorded push needs; the body is already validated. */
export interface IngestPush {
  readonly db: Db;
  /** The push-fed source's definition. */
  readonly definition: SourceDefinition;
  /** The machine that pushed. */
  readonly reporter: ReporterRow;
  /** The validated push body. */
  readonly body: unknown;
  readonly now: Date;
}

/** Records a validated push and folds it into the source's value and gauges. */
export async function recordIngestPush(push: IngestPush): Promise<void> {
  const { db, definition, reporter, body, now } = push;
  const ingest = definition.ingest;
  if (ingest === undefined) {
    throw new Error(`source ${definition.id} is not push-fed`);
  }

  await storeReporterPush(db, reporter.id, definition.id, body, now);

  const combined = ingest.combine(await readReporterPushes(db, definition.id));
  await recordSourceSuccess(db, definition.id, combined, now);
  await recordReadings(db, ingest.readings(combined, now), now);
}
