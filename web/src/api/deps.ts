import type { Db } from '../db/client';
import type { DeviceRecord } from '../device/devices';
import type { FirmwareRelease } from '../firmware/firmware';
import type { FrameInputs } from '../frame/frame-service';
import type { Settings } from '../settings/settings';
import type { SourceRegistry } from '../sources/registry';
import type { Clock } from '../time/clock';

export interface SourceFetchContext {
  readonly signal?: AbortSignal;
  readonly now: Date;
  readonly previous?: unknown;
  readonly settings: Settings;
}

export type SourceFetcher = (context: SourceFetchContext) => Promise<unknown>;

export type SourceFetchers = Readonly<Record<string, SourceFetcher>>;

export type FrameInputsProvider = (
  device: DeviceRecord,
  now: Date,
) => FrameInputs | Promise<FrameInputs>;

export interface ApiDeps {
  readonly db: Db;
  readonly clock: Clock;
  readonly sources: SourceRegistry;
  readonly fetchers: SourceFetchers;
  readonly frameInputs: FrameInputsProvider;
  readonly cronSecret?: string;
  readonly firmwareRelease: FirmwareRelease | null;
}
