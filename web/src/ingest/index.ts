/**
 * The ingest module (web/SPEC.md → Modules → Ingest service).
 *
 * Reporters push locally-only data to `POST /api/v1/ingest/:source` with a
 * bearer token. This module owns both halves: the **tokens** the owner creates
 * and revokes on the Reporters screen, and the **push** itself — validated per
 * source with zod, stored per machine and combined per source into the value
 * and gauges the next frame is built from.
 *
 * The HTTP surface lives in `../api/ingest.ts`, so the whole feature is
 * exercised through the route in tests.
 */

export {
  createReporter,
  findReporterByToken,
  listReporters,
  readReporterPushes,
  revokeReporter,
  storeReporterPush,
  MAX_REPORTER_NAME_LENGTH,
  type CreatedReporter,
  type ReporterSummary,
} from './reporters';
export { recordIngestPush, type IngestPush } from './service';
