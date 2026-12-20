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
import {
  CALENDAR_SOURCE_ID,
  createCalendarFetcher,
  listCalendarLinks,
} from '../calendar';
import { createFileDb } from '../db/client';
import { migrateDb } from '../db/migrate';
import { storedFrameInputsProvider } from '../frame/inputs';
import { appSources } from '../sources/definitions';
import {
  createOpenRouterActivityFetcher,
  OPENROUTER_ACTIVITY_SOURCE_ID,
} from '../sources/openrouter-activity';
import { createGrokFetcher, GROK_SOURCE_ID } from '../sources/grok';
import { createGrokBotFetcher, GROKBOT_SOURCE_ID } from '../sources/grokbot';
import { createOpenRouterFetcher } from '../sources/openrouter';
import {
  createOpenRouterSpendFetcher,
  OPENROUTER_SPEND_SOURCE_ID,
} from '../sources/openrouter-spend';
import {
  CLAUDE_CODE_SOURCE_ID,
  createClaudeCodeFetcher,
} from '../sources/claude-code';
import { weatherFetcher } from '../sources/weather';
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
    sources: appSources,
    // Source fetchers, keyed by source id, are registered with their sources.
    // The calendar merges the links pasted on Settings with any in Doppler; the
    // OpenRouter balance reads its key from Doppler, and the Claude usage probe
    // its `claude setup-token` token.
    fetchers: {
      weather: weatherFetcher,
      [CALENDAR_SOURCE_ID]: createCalendarFetcher({
        urls: config.icsUrls,
        loadLinks: () => listCalendarLinks(db),
      }),
      openrouter: createOpenRouterFetcher({ apiKey: config.openRouterApiKey }),
      [CLAUDE_CODE_SOURCE_ID]: createClaudeCodeFetcher({
        token: config.claudeCodeOAuthToken,
      }),
      [OPENROUTER_ACTIVITY_SOURCE_ID]: createOpenRouterActivityFetcher({
        managementKey: config.openRouterManagementKey,
      }),
      [OPENROUTER_SPEND_SOURCE_ID]: createOpenRouterSpendFetcher({
        managementKey: config.openRouterManagementKey,
      }),
      [GROK_SOURCE_ID]: createGrokFetcher({
        managementKeys: config.xaiManagementKeys,
      }),
      [GROKBOT_SOURCE_ID]: createGrokBotFetcher({
        url: config.grokBotSupabaseUrl,
        key: config.grokBotSupabaseKey,
      }),
    },
    // The frame's inputs: the device's active layout and playback state composed with
    // #19's stored source data and settings. The badge and attention layers
    // arrive with later tickets.
    frameInputs: storedFrameInputsProvider(db),
    // Vercel signs the source cron with this; unset locally, where the cron
    // route is simply never called.
    cronSecret: config.cronSecret,
    // The owner registers a firmware release through the environment (Doppler);
    // with none set the server has nothing to offer.
    firmwareRelease: config.firmwareRelease,
  };
}
