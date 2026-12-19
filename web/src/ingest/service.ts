import type { Db } from '../db/client';
import type { ReporterRow } from '../db/schema';
import { recordReadings } from '../gauges';
import type { SourceDefinition } from '../sources/registry';
import { recordSourceSuccess } from '../sources/state';
import { readReporterPushes, storeReporterPush } from './reporters';

export interface IngestPush {
  readonly db: Db;
  readonly definition: SourceDefinition;
  readonly reporter: ReporterRow;
  readonly body: unknown;
  readonly now: Date;
}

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
