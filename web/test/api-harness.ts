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

import type { PairRequest, Status } from 'protocol';

import { GET as frameGET } from '../app/api/v1/frame/route';
import { POST as pairPOST } from '../app/api/v1/devices/pair/route';
import { GET as firmwareGET } from '../app/api/v1/firmware/route';
import { POST as statusPOST } from '../app/api/v1/status/route';
import type { ApiDeps } from '../src/api/deps';
import { injectApiDeps } from '../src/api/runtime';
import { createInMemoryDb, closeDb } from '../src/db/client';
import { migrateDb } from '../src/db/migrate';
import { seedDevice, seedDevDevice } from '../src/db/seed';
import type { DeviceRow } from '../src/db/schema';
import {
  findDeviceByToken,
  recordDevicePoll,
  removeDevice,
  type DeviceRecord,
} from '../src/device/devices';
import {
  claimPairingCode,
  type ClaimOutcome,
} from '../src/device/pairing';
import type { FirmwareRelease } from '../src/firmware/firmware';
import {
  lastFrame as lastFrameOf,
  type Frame,
} from '../src/frame/frame-service';
import {
  listDevices,
  pairDeviceByCode,
  type DeviceSummary,
  type PairByCodeResult,
} from '../src/dashboard/devices';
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
  'GET /api/v1/firmware': firmwareGET,
  'POST /api/v1/devices/pair': pairPOST,
  'POST /api/v1/status': statusPOST,
};

export interface ApiHarnessOptions {
  /** The instant the injected clock starts at (default: 2026-01-01T00:00:00Z). */
  readonly now?: Date | string | number;
  /** The dev token seeded into the database (default: a test-only token). */
  readonly devToken?: string;
  /** Reuse a fake-fetcher set instead of creating a fresh one. */
  readonly fetchers?: FakeFetchers;
  /** Reuse a fake-input set instead of creating a fresh one. */
  readonly frameInputs?: FakeFrameInputs;
  /** The firmware release the server offers; none by default. */
  readonly firmwareRelease?: FirmwareRelease | null;
}

export interface SeedDeviceOptions {
  readonly token: string;
  readonly id?: string;
  readonly name?: string;
  readonly hwId?: string | null;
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
  /** The Devices page's list, newest first. */
  listDevices(): Promise<DeviceSummary[]>;
  /** Removes a device; its token then gets `401` (ticket #14 wires the UI). */
  remove(deviceId: string): Promise<boolean>;
}

export interface ApiHarness {
  readonly deps: ApiDeps;
  readonly clock: FakeClock;
  readonly fetchers: FakeFetchers;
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
  /** The owner's dashboard actions, not yet behind a route of their own. */
  readonly dashboard: DashboardActions;
  /** Inserts another device, e.g. to prove database isolation between harnesses. */
  seedDevice(options: SeedDeviceOptions): Promise<DeviceRow>;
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
  const frameInputs = options.frameInputs ?? createFakeFrameInputs();
  const devToken = options.devToken ?? 'test-dev-token';

  const db = createInMemoryDb();
  await migrateDb(db);
  await seedDevDevice(db, devToken, clock.now());

  const deps: ApiDeps = {
    db,
    clock,
    fetchers: fetchers.fetchers,
    frameInputs: frameInputs.provider,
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
    if (handler === undefined) {
      return new Response('not found', { status: 404 });
    }
    return handler(injectApiDeps(received, deps));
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
      async checkFirmware(current): Promise<Response> {
        return request(
          `/api/v1/firmware?v=${encodeURIComponent(current)}`,
          { headers: { authorization: `Bearer ${token}` } },
        );
      },
    };
  }

  return {
    deps,
    clock,
    fetchers,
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
      remove(deviceId) {
        return removeDevice(db, deviceId);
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
