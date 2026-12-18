/**
 * The runtime's dependencies, and the one seam tests inject through.
 *
 * In production every `Request` resolves to the app's real dependencies: the
 * configured database (migrated and seeded), the system clock and the real
 * source fetchers. In tests, the harness attaches its own deps to the request
 * with {@link injectApiDeps}, so the real route handler runs unchanged against
 * an in-memory database and a controllable clock.
 */

import { appConfig } from '../config';
import { createFileDb } from '../db/client';
import { migrateDb } from '../db/migrate';
import { defaultFrameInputs } from '../frame/frame-service';
import { systemClock } from '../time/clock';
import type { ApiDeps } from './deps';

const injected = new WeakMap<Request, ApiDeps>();

/**
 * Attaches `deps` to a request, for in-process tests. The production path never
 * calls this; it is the deliberate seam the API test harness uses.
 */
export function injectApiDeps(request: Request, deps: ApiDeps): Request {
  injected.set(request, deps);
  return request;
}

/** The dependencies for one request: injected in tests, otherwise the runtime's. */
export function resolveApiDeps(request: Request): Promise<ApiDeps> {
  const overridden = injected.get(request);
  return overridden === undefined ? runtimeDeps() : Promise.resolve(overridden);
}

let runtime: Promise<ApiDeps> | undefined;

/**
 * The app's dependencies, built once per process: the database opened and
 * migrated, the clock and fetchers wired in. Devices arrive through pairing
 * (#5); the seeded development device lives only in the test harness.
 */
export function runtimeDeps(): Promise<ApiDeps> {
  runtime ??= createRuntimeDeps();
  return runtime;
}

async function createRuntimeDeps(): Promise<ApiDeps> {
  const config = appConfig();
  const db = createFileDb(config.databaseUrl, {
    authToken: config.databaseAuthToken,
  });
  await migrateDb(db);

  return {
    db,
    clock: systemClock,
    // Sources arrive in later tickets; the registry starts empty.
    fetchers: {},
    // The real inputs (active layout, source data, badge, attention) arrive
    // with layouts and sources (#16, #19); until then the hello layout.
    frameInputs: () => defaultFrameInputs(),
    // The owner registers a firmware release through the environment (Doppler);
    // with none set the server has nothing to offer.
    firmwareRelease: config.firmwareRelease,
  };
}
