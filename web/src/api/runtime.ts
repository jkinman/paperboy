import { appConfig } from '../config';
import { CALENDAR_SOURCE_ID, createCalendarFetcher } from '../calendar';
import { createFileDb } from '../db/client';
import { migrateDb } from '../db/migrate';
import { storedFrameInputsProvider } from '../frame/inputs';
import { appSources } from '../sources/definitions';
import {
  createOpenRouterActivityFetcher,
  OPENROUTER_ACTIVITY_SOURCE_ID,
} from '../sources/openrouter-activity';
import { createOpenRouterFetcher } from '../sources/openrouter';
import {
  CLAUDE_CODE_SOURCE_ID,
  createClaudeCodeFetcher,
} from '../sources/claude-code';
import { weatherFetcher } from '../sources/weather';
import { systemClock } from '../time/clock';
import type { ApiDeps } from './deps';

const injected = new WeakMap<Request, ApiDeps>();

export function injectApiDeps(request: Request, deps: ApiDeps): Request {
  injected.set(request, deps);
  return request;
}

export function resolveApiDeps(request: Request): Promise<ApiDeps> {
  const overridden = injected.get(request);
  return overridden === undefined ? runtimeDeps() : Promise.resolve(overridden);
}

let runtime: Promise<ApiDeps> | undefined;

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
    fetchers: {
      weather: weatherFetcher,
      [CALENDAR_SOURCE_ID]: createCalendarFetcher({ urls: config.icsUrls }),
      openrouter: createOpenRouterFetcher({ apiKey: config.openRouterApiKey }),
      [CLAUDE_CODE_SOURCE_ID]: createClaudeCodeFetcher({
        token: config.claudeCodeOAuthToken,
      }),
      [OPENROUTER_ACTIVITY_SOURCE_ID]: createOpenRouterActivityFetcher({
        managementKey: config.openRouterManagementKey,
      }),
    },
    frameInputs: storedFrameInputsProvider(db),
    cronSecret: config.cronSecret,
    firmwareRelease: config.firmwareRelease,
  };
}
