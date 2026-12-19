/**
 * The in-process API test helper (web/SPEC.md, Testing Decisions → Seam 1).
 *
 * A test asks for a harness, then acts as a device against the *real* route
 * handlers — the same modules Next.js serves — with no server, no network and
 * no wall clock. Each harness gets its own in-memory SQLite database, an
 * injected controllable clock and injected fake source fetchers:
 *
 *   const api = await createApiHarness();
 *   const frame = await api.device().getFrame();
 *   expect(frame.status).toBe(200);
 *   api.clock.advance(60_000);
 *
 * Dependencies are attached to each `Request` (see `src/api/runtime.ts`), so
 * several harnesses can run at once and nothing is shared between them except
 * the code under test. This is the deliberate seam the first deliverable
 * establishes; later tickets add their routes to {@link ROUTES}.
 */

import type { ButtonKey, PairRequest, Status } from 'protocol';

import { GET as cronGET } from '../app/api/cron/sources/route';
import { POST as buttonPOST } from '../app/api/v1/button/route';
import { GET as frameGET } from '../app/api/v1/frame/route';
import { POST as ingestPOST } from '../app/api/v1/ingest/[source]/route';
import { POST as pairPOST } from '../app/api/v1/devices/pair/route';
import { GET as firmwareGET } from '../app/api/v1/firmware/route';
import { POST as statusPOST } from '../app/api/v1/status/route';
import type { CronRunResponse } from '../src/api/cron';
import type { ApiDeps } from '../src/api/deps';
import { injectApiDeps } from '../src/api/runtime';
import { applySettingsForm, type SettingsFormState } from '../src/dashboard/settings';
import {
  forceFullRefresh,
  listDevices,
  pairDeviceByCode,
  renameDevice,
  type DeviceSummary,
  type PairByCodeResult,
} from '../src/dashboard/devices';
import { createInMemoryDb, closeDb } from '../src/db/client';
import { migrateDb } from '../src/db/migrate';
import { seedDevice, seedDevDevice } from '../src/db/seed';
import type { DeviceMode, DeviceRow } from '../src/db/schema';
import {
  findDeviceByToken,
  recordDevicePoll,
  removeDevice,
  setDeviceBadge,
  type DeviceRecord,
} from '../src/device/devices';
import { setDeviceMode } from '../src/device/rotation';
import {
  addDeviceLayout,
  listDeviceLayouts,
  showDeviceLayout,
  type DeviceLayoutEntry,
} from '../src/device/layouts';
import {
  claimPairingCode,
  type ClaimOutcome,
} from '../src/device/pairing';
import type { FirmwareRelease } from '../src/firmware/firmware';
import {
  createLayout,
  getLayout as getLayoutFromStore,
  type LayoutRecord,
  type StoredWidgetInstance,
} from '../src/layouts';
import {
  createRotation,
  listLayoutOptions,
  listRotations,
  renameRotation,
  reorderRotation,
  setLayoutDwell,
  type LayoutOption,
  type RotationView,
} from '../src/dashboard/rotations';
import {
  createLayoutForEditor,
  listLayoutSummaries,
  previewPng as previewLayoutPng,
  previewWidgets,
  renameLayoutForEditor,
  saveLayout,
  widgetOptions,
  type LayoutSummary,
  type SaveLayoutResult,
  type WidgetOption,
} from '../src/dashboard/layouts';
import {
  createQuietHours,
  createSchedule,
  listQuietHoursViews,
  listScheduleViews,
  removeQuietHours,
  removeSchedule,
  type NewQuietHoursInput,
  type NewScheduleInput,
  type QuietHoursView,
  type ScheduleView,
} from '../src/dashboard/schedules';
import {
  lastFrame as lastFrameOf,
  type Frame,
} from '../src/frame/frame-service';
import {
  storedFrameInputsProvider,
} from '../src/frame/inputs';
import type { RenderedFrame } from '../src/rendering';
import {
  readGauges,
  readReadings,
  recordReadings,
  type Gauge,
  type Reading,
} from '../src/gauges';
import {
  createReporter,
  listReporters,
  revokeReporter,
  type CreatedReporter,
  type ReporterSummary,
} from '../src/ingest';
import { readSettings, writeSettings, type Settings } from '../src/settings/settings';
import {
  createSourceRegistry,
  type SourceDefinition,
  type SourceRegistry,
} from '../src/sources/registry';
import { listSourceStatuses, type SourceStatus } from '../src/sources/status';
import type { Geocoder } from '../src/sources/weather';
import { createFakeClock, type FakeClock } from './fake-clock';
import {
  createFakeFrameInputs,
  type FakeFrameInputs,
} from './fake-frame-inputs';
import { createFakeFetchers, type FakeFetchers } from './fake-fetchers';
import { decodeFrameResponse, type DeviceFrame } from './frame-decoder';

const BASE_URL = 'http://paperboy.test';

/** The real route handlers, keyed by `METHOD /path`. Tickets add theirs here. */
const ROUTES: Readonly<
  Record<string, (request: Request) => Promise<Response>>
> = {
  'GET /api/v1/frame': frameGET,
  'GET /api/cron/sources': cronGET,
  'GET /api/v1/firmware': firmwareGET,
  'POST /api/v1/button': buttonPOST,
  'POST /api/v1/devices/pair': pairPOST,
  'POST /api/v1/status': statusPOST,
};

/** The real dynamic routes, matched by a pattern. Tickets add theirs here. */
const DYNAMIC_ROUTES: ReadonlyArray<{
  readonly method: string;
  readonly pattern: RegExp;
  readonly handler: (
    request: Request,
    match: RegExpMatchArray,
  ) => Promise<Response>;
}> = [
  {
    method: 'POST',
    pattern: /^\/api\/v1\/ingest\/([^/]+)$/,
    handler: (request, match) =>
      ingestPOST(request, {
        params: Promise.resolve({ source: decodeURIComponent(match[1]!) }),
      }),
  },
];

export interface ApiHarnessOptions {
  /** The instant the injected clock starts at (default: 2026-01-01T00:00:00Z). */
  readonly now?: Date | string | number;
  /** The dev token seeded into the database (default: a test-only token). */
  readonly devToken?: string;
  /** Reuse a fake-fetcher set instead of creating a fresh one. */
  readonly fetchers?: FakeFetchers;
  /** Reuse a fake-input set instead of creating a fresh one. */
  readonly frameInputs?: FakeFrameInputs;
  /** The sources the server is configured with (default: none). */
  readonly sources?: readonly SourceDefinition[];
  /** The environment the Sources page reads credentials from (default: empty). */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /**
   * The cron secret the route checks. Defaults to a test-only value; the empty
   * string means "not configured", which the route treats as trusted nobody.
   */
  readonly cronSecret?: string;
  /** The firmware release the server offers; none by default. */
  readonly firmwareRelease?: FirmwareRelease | null;
}

export interface SeedDeviceOptions {
  readonly token: string;
  readonly id?: string;
  readonly name?: string;
  readonly hwId?: string | null;
}

/** A stored layout to seed, e.g. to add to a device or rotation. */
export interface SeedLayoutOptions {
  readonly id?: string;
  readonly name: string;
  readonly widgets: readonly StoredWidgetInstance[];
}

/** The Rotations screen's actions, as the page's forms invoke them (#16). */
export interface RotationActions {
  create(
    name: string,
    layoutIds: readonly string[],
  ): Promise<RotationView>;
  list(): Promise<RotationView[]>;
  listLayouts(): Promise<LayoutOption[]>;
  reorder(
    rotationId: string,
    orderedLayoutIds: readonly string[],
  ): Promise<void>;
  setDwell(
    rotationId: string,
    layoutId: string,
    dwellSeconds: number | null,
  ): Promise<void>;
  rename(rotationId: string, name: string): Promise<void>;
}

/** Quiet hours, as the Settings screen's forms invoke them (#113). */
export interface QuietHoursActions {
  createQuietHours(input: NewQuietHoursInput): Promise<QuietHoursView>;
  listQuietHours(): Promise<QuietHoursView[]>;
  removeQuietHours(id: string): Promise<boolean>;
}

/** The Schedules screen's actions plus the shared quiet-hours helpers (#22, #113). */
export interface ScheduleActions extends QuietHoursActions {
  create(input: NewScheduleInput): Promise<ScheduleView>;
  list(): Promise<ScheduleView[]>;
  remove(id: string): Promise<boolean>;
}

/** The Layout editor's actions, as its module exposes them (#18). */
export interface LayoutActions {
  /** Every layout the editor can open, with its widget count (#18 UI). */
  list(): Promise<LayoutSummary[]>;
  /** One layout as the editor reads it, or null when it is gone. */
  get(layoutId: string): Promise<LayoutRecord | null>;
  /** Creates an empty layout for the owner to fill in the editor. */
  create(name: string): Promise<LayoutRecord>;
  /** Renames a layout; false when there is none with that id. */
  rename(layoutId: string, name: string): Promise<boolean>;
  /** Every widget type the owner can add, from the registry. */
  options(): readonly WidgetOption[];
  /** Saves an edited layout's widget instances, snapping and refusing overlaps. */
  save(
    layoutId: string,
    widgets: readonly StoredWidgetInstance[],
  ): Promise<SaveLayoutResult>;
  /** The real server-rendered preview of a draft layout, at 1:1. */
  preview(widgets: readonly StoredWidgetInstance[]): Promise<RenderedFrame>;
  /** The same preview as a base64 PNG, for the editor's <img> (#18 UI). */
  previewPng(widgets: readonly StoredWidgetInstance[]): Promise<string>;
}

/** What a test observes when it acts as a device. */
export interface DeviceClient {
  readonly token: string;
  /** Polls the frame endpoint, decoding the response like the firmware would. */
  getFrame(options?: {
    readonly full?: boolean;
    readonly ifNoneMatch?: string;
  }): Promise<DeviceFrame>;
  /** Posts a status report the way the firmware does; resolves to its status. */
  reportStatus(status: Status): Promise<number>;
  /** Presses a server-side key (`POST /button`) and returns the new frame. */
  pressButton(key: ButtonKey): Promise<DeviceFrame>;
  /** Checks for a firmware update the way the firmware does (`GET /firmware`). */
  checkFirmware(current: string): Promise<Response>;
}

/** A decoded `POST /devices/pair` response: pending or paired. */
export interface PairAttempt {
  /** `202` while the code waits, `200` once the device has its token. */
  readonly status: number;
  readonly pairingCode?: string;
  readonly expiresS?: number;
  readonly deviceId?: string;
  readonly token?: string;
}

/** The owner's dashboard actions from web/SPEC.md, exercised by tickets #6+ */
export interface DashboardActions {
  /** Claims a device's pairing code (the pairing service's raw outcome). */
  claim(code: string): Promise<ClaimOutcome>;
  /**
   * The Devices page's pair-by-code, exactly as the page's form invokes it: a
   * code in, a result the UI can render out.
   */
  pairByCode(code: string): Promise<PairByCodeResult>;
  /** The Devices page's list, newest first (each with its last frame thumbnail). */
  listDevices(): Promise<DeviceSummary[]>;
  /** Renames a device the way the Devices page's rename form does. */
  rename(deviceId: string, name: string): Promise<boolean>;
  /** Forces the device's next poll to be a full `gray2` refresh (ticket #14). */
  forceFull(deviceId: string): Promise<boolean>;
  /** Removes a device; its token then gets `401` (ticket #14 wires the UI). */
  remove(deviceId: string): Promise<boolean>;
  /** The Rotations screen's actions (#16). */
  readonly rotations: RotationActions;
  /** The Schedules screen's actions (#22). */
  readonly schedules: ScheduleActions;
  /** The Layout editor's actions (#18). */
  readonly layouts: LayoutActions;
  /** Switches a device between cycling and pinned (#16, #17). */
  setMode(deviceId: string, mode: DeviceMode): Promise<void>;
  /**
   * Appends a layout to a device's own list with the five-minute default dwell
   * (or an explicit dwell for testing overrides) (#114).
   */
  addLayout(
    deviceId: string,
    layoutId: string,
    dwellSeconds?: number | null,
  ): Promise<boolean>;
  /** Show now: makes a chosen device layout current and restarts its dwell (#114). */
  setLayout(deviceId: string, layoutId: string): Promise<boolean>;
  /** The device's ordered layouts and dwells (#114). */
  deviceLayouts(deviceId: string): Promise<DeviceLayoutEntry[]>;
  /** Turns a device's cycling/pinned badge on or off (#17). */
  setBadge(deviceId: string, badge: boolean): Promise<void>;
}

/** The Settings page's server-side read, write, form save and quiet hours. */
export interface SettingsClient extends QuietHoursActions {
  /** Reads the persisted settings (or the defaults before anything is saved). */
  read(): Promise<Settings>;
  /** Merges `patch` into the stored settings. */
  write(patch: Partial<Settings>): Promise<Settings>;
  /** Saves the Settings form exactly as the page's action does. */
  saveForm(form: FormData, geocode?: Geocoder): Promise<SettingsFormState>;
}

/**
 * The gauge model's read/write, as a provider's source and the gauge widget use
 * them (web/SPEC.md → Modules → Usage/gauge model; ticket #23).
 */
export interface GaugesClient {
  /** Records readings the way a source would: coalescing and pruning apply. */
  record(readings: readonly Reading[], now?: Date): Promise<void>;
  /** The gauges the readings describe, using the stored settings and clock. */
  read(): Promise<Gauge[]>;
  /** A gauge's stored readings, oldest first, for storage assertions. */
  readings(gaugeId?: string): Promise<Reading[]>;
}

/**
 * The ingest module, as a reporter and the Reporters screen use it (web/SPEC.md
 * → Modules → Ingest service; ticket #25). A push goes through the real route;
 * the reporter actions are the ones the Reporters screen invokes.
 */
export interface IngestClient {
  /** Pushes `body` to `source` through the real route, with a reporter token. */
  push(
    source: string,
    body: unknown,
    options: { readonly token: string },
  ): Promise<Response>;
  /** The Reporters screen: creates a machine's token, returned once. */
  createReporter(name: string): Promise<CreatedReporter>;
  /** The Reporters screen's list, newest first. */
  listReporters(): Promise<ReporterSummary[]>;
  /** The Reporters screen: revokes a machine's token. */
  revokeReporter(id: string): Promise<boolean>;
}

/** A cron run's outcome: the status, and the body when it was accepted. */
export interface CronRun {
  readonly status: number;
  readonly body: CronRunResponse | null;
}

export interface ApiHarness {
  readonly deps: ApiDeps;
  readonly clock: FakeClock;
  readonly fetchers: FakeFetchers;
  /** The sources the server is configured with. */
  readonly sources: SourceRegistry;
  /** The environment the Sources page reads credentials from. */
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The frame inputs the next poll renders from; change one and poll again. */
  readonly frameInputs: FakeFrameInputs;
  /** The token of the device seeded at startup. */
  readonly devToken: string;
  /** Sends a request through the real route handler for its method and path. */
  request(input: string | URL | Request, init?: RequestInit): Promise<Response>;
  /** A client that acts as a device, defaulting to the seeded dev token. */
  device(options?: { readonly token?: string }): DeviceClient;
  /** Posts a pairing request as a device would, decoding the response. */
  pair(request: PairRequest): Promise<PairAttempt>;
  /** Calls the source cron as Vercel does, with the configured secret by default. */
  runCron(options?: { readonly authorization?: string }): Promise<CronRun>;
  /** The Sources page's data: each source's status. */
  sourceStatuses(): Promise<SourceStatus[]>;
  /** The Settings page's read/write, as the page and its form use them. */
  readonly settings: SettingsClient;
  /** The gauge model's read/write, as a source and the widget use them. */
  readonly gauges: GaugesClient;
  /** The ingest module, as a reporter and the Reporters screen use it. */
  readonly ingest: IngestClient;
  /** The owner's dashboard actions, not yet behind a route of their own. */
  readonly dashboard: DashboardActions;
  /** Inserts another device, e.g. to prove database isolation between harnesses. */
  seedDevice(options: SeedDeviceOptions): Promise<DeviceRow>;
  /** Inserts a stored layout, e.g. to add to a device or rotation. */
  seedLayout(options: SeedLayoutOptions): Promise<LayoutRecord>;
  /**
   * Stands in for the server sending a device a particular `X-Paperboy-Next`
   * (e.g. a quiet-hours-length sleep, #16), recording it as the interval last
   * sent so offline marking can count three of it.
   */
  setNextPollInterval(token: string, seconds: number): Promise<void>;
  /** The stored device row for a token, for clock and state assertions. */
  deviceRecord(token: string): Promise<DeviceRecord | null>;
  /** The last frame stored for a token's device, for cache/thumbnail assertions. */
  lastFrame(token: string): Promise<Frame | null>;
  /** Releases the harness's database. */
  close(): Promise<void>;
}

/**
 * Builds a harness: a fresh in-memory database (migrated and seeded) behind the
 * real route handlers, with a controllable clock and fake fetchers.
 */
export async function createApiHarness(
  options: ApiHarnessOptions = {},
): Promise<ApiHarness> {
  const clock = createFakeClock(options.now ?? '2026-01-01T00:00:00.000Z');
  const fetchers = options.fetchers ?? createFakeFetchers();
  const devToken = options.devToken ?? 'test-dev-token';
  const sources = createSourceRegistry(options.sources ?? []);
  const env = options.env ?? {};
  const cronSecret = options.cronSecret ?? 'test-cron-secret';

  const db = createInMemoryDb();
  await migrateDb(db);
  await seedDevDevice(db, devToken, clock.now());

  // The device's real inputs (its active layout, the stored sources and
  // settings) with any test override layered on top; a test with no override
  // sees exactly what production resolves.
  const frameInputs =
    options.frameInputs ?? createFakeFrameInputs(storedFrameInputsProvider(db));

  const deps: ApiDeps = {
    db,
    clock,
    sources,
    fetchers: fetchers.fetchers,
    // The real inputs: the active layout and the stored sources and settings,
    // with the fake's overrides (a layout, a badge) on top, exactly as the
    // runtime composes them.
    frameInputs: (device, now) => frameInputs.provider(device, now),
    cronSecret,
    firmwareRelease: options.firmwareRelease ?? null,
  };

  async function request(
    input: string | URL | Request,
    init?: RequestInit,
  ): Promise<Response> {
    const received =
      input instanceof Request
        ? input
        : new Request(new URL(input, BASE_URL), init);
    const url = new URL(received.url);
    const handler = ROUTES[`${received.method} ${url.pathname}`];
    if (handler !== undefined) {
      return handler(injectApiDeps(received, deps));
    }
    for (const route of DYNAMIC_ROUTES) {
      if (route.method !== received.method) {
        continue;
      }
      const match = url.pathname.match(route.pattern);
      if (match !== null) {
        return route.handler(injectApiDeps(received, deps), match);
      }
    }
    return new Response('not found', { status: 404 });
  }

  function device({ token = devToken }: { token?: string } = {}): DeviceClient {
    return {
      token,
      async getFrame(frameOptions = {}): Promise<DeviceFrame> {
        const path = frameOptions.full
          ? '/api/v1/frame?full=1'
          : '/api/v1/frame';
        const headers: Record<string, string> = {
          authorization: `Bearer ${token}`,
        };
        if (frameOptions.ifNoneMatch !== undefined) {
          headers['if-none-match'] = frameOptions.ifNoneMatch;
        }
        const response = await request(path, { headers });
        return decodeFrameResponse(response);
      },
      async reportStatus(status): Promise<number> {
        const response = await request('/api/v1/status', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(status),
        });
        return response.status;
      },
      async pressButton(key): Promise<DeviceFrame> {
        const response = await request('/api/v1/button', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ key }),
        });
        return decodeFrameResponse(response);
      },
      async checkFirmware(current): Promise<Response> {
        return request(
          `/api/v1/firmware?v=${encodeURIComponent(current)}`,
          { headers: { authorization: `Bearer ${token}` } },
        );
      },
    };
  }

  const quietHoursActions: QuietHoursActions = {
    createQuietHours(input) {
      return createQuietHours(db, input, clock.now());
    },
    listQuietHours() {
      return listQuietHoursViews(db);
    },
    removeQuietHours(id) {
      return removeQuietHours(db, id);
    },
  };

  return {
    deps,
    clock,
    fetchers,
    sources,
    env,
    frameInputs,
    devToken,
    request,
    device,
    async pair(body) {
      const response = await request('/api/v1/devices/pair', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await response.json()) as Record<string, unknown>;
      return { ...payload, status: response.status } as PairAttempt;
    },
    async runCron(cronOptions = {}) {
      const authorization =
        cronOptions.authorization ?? `Bearer ${cronSecret}`;
      const response = await request('/api/cron/sources', {
        headers: { authorization },
      });
      const body =
        response.status === 200
          ? ((await response.json()) as CronRunResponse)
          : null;
      return { status: response.status, body };
    },
    sourceStatuses() {
      return listSourceStatuses(db, sources, env);
    },
    settings: {
      read() {
        return readSettings(db);
      },
      write(patch) {
        return writeSettings(db, patch, clock.now());
      },
      saveForm(form, geocode) {
        return applySettingsForm(db, form, clock.now(), geocode);
      },
      ...quietHoursActions,
    },
    gauges: {
      record(readings, now) {
        return recordReadings(db, readings, now ?? clock.now());
      },
      async read() {
        return readGauges(db, await readSettings(db), clock.now());
      },
      readings(gaugeId) {
        return readReadings(db, gaugeId === undefined ? {} : { gaugeId });
      },
    },
    ingest: {
      push(source, body, options) {
        return request(`/api/v1/ingest/${encodeURIComponent(source)}`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${options.token}`,
          },
          body: JSON.stringify(body),
        });
      },
      createReporter(name) {
        return createReporter(db, name, clock.now());
      },
      listReporters() {
        return listReporters(db);
      },
      revokeReporter(id) {
        return revokeReporter(db, id);
      },
    },
    dashboard: {
      claim(code) {
        return claimPairingCode(db, code, clock.now());
      },
      pairByCode(code) {
        return pairDeviceByCode(db, code, clock.now());
      },
      listDevices() {
        return listDevices(db, clock.now());
      },
      rename(deviceId, name) {
        return renameDevice(db, deviceId, name);
      },
      forceFull(deviceId) {
        return forceFullRefresh(db, deviceId);
      },
      remove(deviceId) {
        return removeDevice(db, deviceId);
      },
      rotations: {
        create(name, layoutIds) {
          return createRotation(db, name, layoutIds, clock.now());
        },
        list() {
          return listRotations(db);
        },
        listLayouts() {
          return listLayoutOptions(db);
        },
        reorder(rotationId, orderedLayoutIds) {
          return reorderRotation(db, rotationId, orderedLayoutIds, clock.now());
        },
        setDwell(rotationId, layoutId, dwellSeconds) {
          return setLayoutDwell(db, rotationId, layoutId, dwellSeconds, clock.now());
        },
        rename(rotationId, name) {
          return renameRotation(db, rotationId, name, clock.now());
        },
      },
      schedules: {
        create(input) {
          return createSchedule(db, input, clock.now());
        },
        list() {
          return listScheduleViews(db);
        },
        remove(id) {
          return removeSchedule(db, id);
        },
        ...quietHoursActions,
      },
      layouts: {
        list() {
          return listLayoutSummaries(db);
        },
        get(layoutId) {
          return getLayoutFromStore(db, layoutId);
        },
        create(name) {
          return createLayoutForEditor(db, name, clock.now());
        },
        rename(layoutId, name) {
          return renameLayoutForEditor(db, layoutId, name, clock.now());
        },
        options() {
          return widgetOptions();
        },
        save(layoutId, widgets) {
          return saveLayout(db, layoutId, widgets, clock.now());
        },
        preview(widgets) {
          return previewWidgets(db, widgets, clock.now());
        },
        previewPng(widgets) {
          return previewLayoutPng(db, widgets, clock.now());
        },
      },
      setMode(deviceId, mode) {
        return setDeviceMode(db, deviceId, mode, clock.now());
      },
      addLayout(deviceId, layoutId, dwellSeconds = null) {
        return addDeviceLayout(
          db,
          deviceId,
          layoutId,
          clock.now(),
          dwellSeconds,
        );
      },
      setLayout(deviceId, layoutId) {
        return showDeviceLayout(db, deviceId, layoutId, clock.now());
      },
      deviceLayouts(deviceId) {
        return listDeviceLayouts(db, deviceId);
      },
      setBadge(deviceId, badge) {
        return setDeviceBadge(db, deviceId, badge);
      },
    },
    async seedDevice(seedOptions) {
      return seedDevice(db, {
        token: seedOptions.token,
        id: seedOptions.id,
        name: seedOptions.name,
        hwId: seedOptions.hwId,
        now: clock.now(),
      });
    },
    async seedLayout(layout) {
      return createLayout(db, layout, clock.now());
    },
    async setNextPollInterval(token, seconds) {
      const device = await findDeviceByToken(db, token);
      if (device === null) {
        throw new Error('no device holds that token');
      }
      await recordDevicePoll(
        db,
        device.id,
        device.lastSeenAt ?? clock.now(),
        seconds,
      );
    },
    async deviceRecord(token) {
      return findDeviceByToken(db, token);
    },
    async lastFrame(token) {
      const device = await findDeviceByToken(db, token);
      return device === null ? null : lastFrameOf(db, device.id);
    },
    async close() {
      await closeDb(db);
    },
  };
}
