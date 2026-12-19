/**
 * The dependencies every API route runs with (web/SPEC.md → Modules).
 *
 * Routes take the database, the clock, the source fetchers and the frame's
 * inputs from here rather than reaching for globals, which is what makes them
 * testable in process: a test attaches its own `ApiDeps` to a `Request` (see
 * {@link injectApiDeps}) and the very same handler runs against an in-memory
 * database, a fake clock and fake inputs.
 */

import type { Db } from '../db/client';
import type { DeviceRecord } from '../device/devices';
import type { FirmwareRelease } from '../firmware/firmware';
import type { FrameInputs } from '../frame/frame-service';
import type { Settings } from '../settings/settings';
import type { SourceRegistry } from '../sources/registry';
import type { Clock } from '../time/clock';

/** What a source fetcher is given when it runs. */
export interface SourceFetchContext {
  readonly signal?: AbortSignal;
  /** The tick's instant, from the injected clock, so a fetch is deterministic. */
  readonly now: Date;
  readonly previous?: unknown;
  /**
   * The owner's settings (web/SPEC.md → Dashboard screens → Settings), so a
   * source can fetch for the configured location, in the configured units.
   */
  readonly settings: Settings;
}

/** One source's fetcher: returns its value or throws. Never called by widgets. */
export type SourceFetcher = (context: SourceFetchContext) => Promise<unknown>;

/** The source fetchers the server can use, keyed by source id. */
export type SourceFetchers = Readonly<Record<string, SourceFetcher>>;

/**
 * Resolves a device's current frame inputs (web/SPEC.md → Modules → Frame
 * service). In production this gathers the active layout, the cached source
 * data, the badge flag and any attention request; #10 ships the default
 * (the hello layout) and later tickets fill it in.
 */
export type FrameInputsProvider = (
  device: DeviceRecord,
  now: Date,
) => FrameInputs | Promise<FrameInputs>;

/** Everything a route handler needs, injected so tests can replace it. */
export interface ApiDeps {
  readonly db: Db;
  readonly clock: Clock;
  /** The sources the server is configured with (web/SPEC.md → Source registry). */
  readonly sources: SourceRegistry;
  readonly fetchers: SourceFetchers;
  readonly frameInputs: FrameInputsProvider;
  /**
   * The Vercel cron secret the cron route checks, so only the scheduler can
   * trigger a refresh. Undefined in a deployment that has not set it, in which
   * case the cron route refuses everyone.
   */
  readonly cronSecret?: string;
  /**
   * The one firmware release the server offers, or null when none is
   * registered. `GET /firmware` serves it and frames advertise it in
   * `X-Paperboy-Fw`; per-device channels (#26 follow-up) will widen this.
   */
  readonly firmwareRelease: FirmwareRelease | null;
}
