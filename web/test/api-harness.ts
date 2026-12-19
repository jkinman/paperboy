import type { ButtonKey, PairRequest, Status } from 'protocol';

import { GET as cronGET } from '../app/api/cron/sources/route';
import { POST as buttonPOST } from '../app/api/v1/button/route';
import { GET as frameGET } from '../app/api/v1/frame/route';
import { GET as viewFrameGET } from '../app/api/v1/view/frame/route';
import { POST as viewButtonPOST } from '../app/api/v1/view/button/route';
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
  openEmulator,
  openInBrowser,
  pairDeviceByCode,
  renameDevice,
  type DeviceSummary,
  type PairByCodeResult,
} from '../src/dashboard/devices';
import { createInMemoryDb, closeDb } from '../src/db/client';
import { migrateDb } from '../src/db/migrate';
import { seedDevice, seedDevDevice } from '../src/db/seed';
import type {
  DeviceMode,
  DeviceRow,
  DeviceViewLinkRow,
} from '../src/db/schema';
import {
  findDeviceByToken,
  recordDevicePoll,
  removeDevice,
  setDeviceBadge,
  type DeviceRecord,
} from '../src/device/devices';
import { setDeviceMode } from '../src/device/playback';
import {
  addDeviceLayout,
  listDeviceLayouts,
  removeDeviceLayout,
  reorderDeviceLayouts,
  setDeviceLayoutDwell,
  showDeviceLayout,
  type DeviceLayoutEntry,
} from '../src/device/layouts';
import {
  claimPairingCode,
  type ClaimOutcome,
} from '../src/device/pairing';
import {
  listViewLinks,
  mintViewLink,
  revokeViewLink,
  type MintedViewLink,
} from '../src/device/view-links';
import type { FirmwareRelease } from '../src/firmware/firmware';
import {
  createLayout,
  getLayout as getLayoutFromStore,
  type LayoutRecord,
  type StoredWidgetInstance,
} from '../src/layouts';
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
  listQuietHoursViews,
  removeQuietHours,
  type NewQuietHoursInput,
  type QuietHoursView,
} from '../src/dashboard/quiet-hours';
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

const ROUTES: Readonly<
  Record<string, (request: Request) => Promise<Response>>
> = {
  'GET /api/v1/frame': frameGET,
  'GET /api/v1/view/frame': viewFrameGET,
  'GET /api/cron/sources': cronGET,
  'GET /api/v1/firmware': firmwareGET,
  'POST /api/v1/button': buttonPOST,
  'POST /api/v1/view/button': viewButtonPOST,
  'POST /api/v1/devices/pair': pairPOST,
  'POST /api/v1/status': statusPOST,
};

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
  readonly now?: Date | string | number;
  readonly devToken?: string;
  readonly fetchers?: FakeFetchers;
  readonly frameInputs?: FakeFrameInputs;
  readonly sources?: readonly SourceDefinition[];
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly cronSecret?: string;
  readonly firmwareRelease?: FirmwareRelease | null;
}

export interface SeedDeviceOptions {
  readonly token: string;
  readonly id?: string;
  readonly name?: string;
  readonly hwId?: string | null;
}

export interface SeedLayoutOptions {
  readonly id?: string;
  readonly name: string;
  readonly widgets: readonly StoredWidgetInstance[];
}

export interface QuietHoursActions {
  createQuietHours(input: NewQuietHoursInput): Promise<QuietHoursView>;
  listQuietHours(): Promise<QuietHoursView[]>;
  removeQuietHours(id: string): Promise<boolean>;
}

export interface LayoutActions {
  list(): Promise<LayoutSummary[]>;
  get(layoutId: string): Promise<LayoutRecord | null>;
  create(name: string): Promise<LayoutRecord>;
  rename(layoutId: string, name: string): Promise<boolean>;
  options(): readonly WidgetOption[];
  save(
    layoutId: string,
    widgets: readonly StoredWidgetInstance[],
  ): Promise<SaveLayoutResult>;
  preview(widgets: readonly StoredWidgetInstance[]): Promise<RenderedFrame>;
  previewPng(widgets: readonly StoredWidgetInstance[]): Promise<string>;
}

export interface DeviceClient {
  readonly token: string;
  getFrame(options?: {
    readonly full?: boolean;
    readonly ifNoneMatch?: string;
  }): Promise<DeviceFrame>;
  reportStatus(status: Status): Promise<number>;
  pressButton(key: ButtonKey): Promise<DeviceFrame>;
  checkFirmware(current: string): Promise<Response>;
}

export interface ViewClient {
  readonly token: string;
  getFrame(options?: { readonly ifNoneMatch?: string }): Promise<DeviceFrame>;
  pressButton(key: ButtonKey): Promise<DeviceFrame>;
}

export interface ViewLinkActions {
  mint(deviceId: string): Promise<MintedViewLink>;
  list(deviceId: string): Promise<DeviceViewLinkRow[]>;
  revoke(id: string): Promise<boolean>;
}

export interface PairAttempt {
  readonly status: number;
  readonly pairingCode?: string;
  readonly expiresS?: number;
  readonly deviceId?: string;
  readonly token?: string;
}

export interface DashboardActions {
  claim(code: string): Promise<ClaimOutcome>;
  pairByCode(code: string): Promise<PairByCodeResult>;
  listDevices(): Promise<DeviceSummary[]>;
  openEmulator(deviceId: string): Promise<string | null>;
  openInBrowser(deviceId: string): Promise<string | null>;
  rename(deviceId: string, name: string): Promise<boolean>;
  forceFull(deviceId: string): Promise<boolean>;
  remove(deviceId: string): Promise<boolean>;
  readonly layouts: LayoutActions;
  setMode(deviceId: string, mode: DeviceMode): Promise<void>;
  addLayout(
    deviceId: string,
    layoutId: string,
    dwellSeconds?: number | null,
  ): Promise<boolean>;
  setLayout(deviceId: string, layoutId: string): Promise<boolean>;
  deviceLayouts(deviceId: string): Promise<DeviceLayoutEntry[]>;
  reorderLayouts(
    deviceId: string,
    orderedLayoutIds: readonly string[],
  ): Promise<boolean>;
  setLayoutDwell(
    deviceId: string,
    layoutId: string,
    dwellSeconds: number | null,
  ): Promise<boolean>;
  removeLayout(deviceId: string, layoutId: string): Promise<boolean>;
  setBadge(deviceId: string, badge: boolean): Promise<void>;
}

export interface SettingsClient extends QuietHoursActions {
  read(): Promise<Settings>;
  write(patch: Partial<Settings>): Promise<Settings>;
  saveForm(form: FormData, geocode?: Geocoder): Promise<SettingsFormState>;
}

export interface GaugesClient {
  record(readings: readonly Reading[], now?: Date): Promise<void>;
  read(): Promise<Gauge[]>;
  readings(gaugeId?: string): Promise<Reading[]>;
}

export interface IngestClient {
  push(
    source: string,
    body: unknown,
    options: { readonly token: string },
  ): Promise<Response>;
  createReporter(name: string): Promise<CreatedReporter>;
  listReporters(): Promise<ReporterSummary[]>;
  revokeReporter(id: string): Promise<boolean>;
}

export interface CronRun {
  readonly status: number;
  readonly body: CronRunResponse | null;
}

export interface ApiHarness {
  readonly deps: ApiDeps;
  readonly clock: FakeClock;
  readonly fetchers: FakeFetchers;
  readonly sources: SourceRegistry;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly frameInputs: FakeFrameInputs;
  readonly devToken: string;
  request(input: string | URL | Request, init?: RequestInit): Promise<Response>;
  device(options?: { readonly token?: string }): DeviceClient;
  view(token: string): ViewClient;
  readonly viewLinks: ViewLinkActions;
  pair(request: PairRequest): Promise<PairAttempt>;
  runCron(options?: { readonly authorization?: string }): Promise<CronRun>;
  sourceStatuses(): Promise<SourceStatus[]>;
  readonly settings: SettingsClient;
  readonly gauges: GaugesClient;
  readonly ingest: IngestClient;
  readonly dashboard: DashboardActions;
  seedDevice(options: SeedDeviceOptions): Promise<DeviceRow>;
  seedLayout(options: SeedLayoutOptions): Promise<LayoutRecord>;
  setNextPollInterval(token: string, seconds: number): Promise<void>;
  deviceRecord(token: string): Promise<DeviceRecord | null>;
  lastFrame(token: string): Promise<Frame | null>;
  close(): Promise<void>;
}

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

  const frameInputs =
    options.frameInputs ?? createFakeFrameInputs(storedFrameInputsProvider(db));

  const deps: ApiDeps = {
    db,
    clock,
    sources,
    fetchers: fetchers.fetchers,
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

  function view(token: string): ViewClient {
    return {
      token,
      async getFrame(frameOptions = {}): Promise<DeviceFrame> {
        const headers: Record<string, string> = {
          authorization: `Bearer ${token}`,
        };
        if (frameOptions.ifNoneMatch !== undefined) {
          headers['if-none-match'] = frameOptions.ifNoneMatch;
        }
        const response = await request('/api/v1/view/frame', { headers });
        return decodeFrameResponse(response);
      },
      async pressButton(key): Promise<DeviceFrame> {
        const response = await request('/api/v1/view/button', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ key }),
        });
        return decodeFrameResponse(response);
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
    view,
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
    viewLinks: {
      mint(deviceId) {
        return mintViewLink(db, deviceId, clock.now());
      },
      list(deviceId) {
        return listViewLinks(db, deviceId);
      },
      revoke(id) {
        return revokeViewLink(db, id);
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
      openEmulator(deviceId) {
        return openEmulator(db, deviceId, clock.now());
      },
      openInBrowser(deviceId) {
        return openInBrowser(db, deviceId, clock.now());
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
      reorderLayouts(deviceId, orderedLayoutIds) {
        return reorderDeviceLayouts(db, deviceId, orderedLayoutIds);
      },
      setLayoutDwell(deviceId, layoutId, dwellSeconds) {
        return setDeviceLayoutDwell(db, deviceId, layoutId, dwellSeconds);
      },
      removeLayout(deviceId, layoutId) {
        return removeDeviceLayout(db, deviceId, layoutId, clock.now());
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
